import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Camera, ChevronDown, ChevronUp, List, Pause, Play, Tag } from 'lucide-react';
import { computeRemainingEdibleMinutes } from '../engine/perishDecay';
import type {
  DispatchPlan,
  RecipientShelter,
  RescueVehicle,
  SurplusDrop,
} from '../engine/types';
import { buildCityLandscape } from './cityLandscape';
import { kmToWorldX, kmToWorldZ } from './coords';
import { createSceneMaterials, type SceneMaterialLibrary } from './materials';
import {
  createDonorNodeGroup,
  createRescueVehicleGroup,
  createShelterNodeGroup,
  type NodeUserData,
} from './models';

export type CameraPresetId = 'overview' | 'chase' | 'street' | 'harbor' | 'overhead';

interface RouteThreeViewportProps {
  drops: SurplusDrop[];
  vehicles: RescueVehicle[];
  shelters: RecipientShelter[];
  plan: DispatchPlan;
  ambientTempC: number;
  selectedVehicleId: string | 'all';
  selectedNodeId: string | null;
  onSelectNode: (node: { kind: 'drop' | 'shelter' | 'vehicle'; id: string }) => void;
  showManifestDrawer?: boolean;
  onToggleManifestDrawer?: () => void;
}

interface LabelAnchor {
  id: string;
  text: string;
  kind: 'shelter' | 'drop' | 'vehicle';
  worldPos: THREE.Vector3;
  objectRef?: THREE.Object3D;
  yOffset?: number;
}

interface AnimatedVehicleState {
  vehicleId: string;
  group: THREE.Group;
  groundCurve: THREE.CatmullRomCurve3 | null;
  fanRotor: THREE.Object3D | null;
  wheels: THREE.Object3D[];
  speedFactor: number;
  phaseOffset: number;
}

interface AnimatedPulseState {
  mesh: THREE.Mesh;
  airCurve: THREE.CatmullRomCurve3;
  phase: number;
  speed: number;
}

const CAMERA_PRESETS: Record<
  CameraPresetId,
  { label: string; pos: [number, number, number]; target: [number, number, number] }
> = {
  overview: { label: 'City View', pos: [-0.8, 12.0, 15.6], target: [0.2, 0.35, 0.2] },
  chase: { label: 'Follow Truck', pos: [-3.5, 4.2, 5.5], target: [0, 0.4, 0] },
  street: { label: 'Street', pos: [-2.6, 5.2, 7.4], target: [1.2, 0.4, -0.4] },
  harbor: { label: 'Harbor', pos: [14.8, 6.8, 11.4], target: [6.4, 0.4, 1.8] },
  overhead: { label: 'Top-Down', pos: [0, 23.0, 1.8], target: [0, 0, 0] },
};

// Pre-allocated scratch math objects (zero GC in render loop)
const _pos = new THREE.Vector3();
const _tan = new THREE.Vector3();
const _lookTarget = new THREE.Vector3();
const _chaseDesiredPos = new THREE.Vector3();
const _chaseDesiredTarget = new THREE.Vector3();
const _proj = new THREE.Vector3();
const _ndc = new THREE.Vector2();

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export function RouteThreeViewport({
  drops,
  vehicles,
  shelters,
  plan,
  ambientTempC,
  selectedVehicleId,
  selectedNodeId,
  onSelectNode,
  showManifestDrawer,
  onToggleManifestDrawer,
}: RouteThreeViewportProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const labelContainerRef = useRef<HTMLDivElement>(null);
  const labelElsRef = useRef<Map<string, HTMLDivElement>>(new Map());

  const [cameraPreset, setCameraPreset] = useState<CameraPresetId>('overview');
  const [isPlaying, setIsPlaying] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    return !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });
  const [showLabels, setShowLabels] = useState<boolean>(true);
  const [hudCollapsed, setHudCollapsed] = useState<boolean>(false);
  const [contextLost, setContextLost] = useState<boolean>(false);
  const [hoveredInfo, setHoveredInfo] = useState<{ label: string; sub: string } | null>(null);
  const [labelAnchors, setLabelAnchors] = useState<LabelAnchor[]>([]);

  const onSelectRef = useRef(onSelectNode);
  onSelectRef.current = onSelectNode;
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const showLabelsRef = useRef(showLabels);
  showLabelsRef.current = showLabels;
  const cameraPresetRef = useRef<CameraPresetId>(cameraPreset);
  cameraPresetRef.current = cameraPreset;
  const selectedVehRef = useRef<string | 'all'>(selectedVehicleId);
  selectedVehRef.current = selectedVehicleId;

  const hoverLookupRef = useRef<Map<string, { label: string; sub: string }>>(new Map());
  const sceneCtxRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    keyLight: THREE.DirectionalLight;
    mats: SceneMaterialLibrary;
    staticGroup: THREE.Group;
    dynamicGroup: THREE.Group;
    hitTargets: THREE.Object3D[];
    animatedVehicles: AnimatedVehicleState[];
    animatedPulses: AnimatedPulseState[];
    beaconMeshes: THREE.Mesh[];
    dynamicDisposables: Array<{ dispose: () => void }>;
    labelAnchors: LabelAnchor[];
    camGoalPos: THREE.Vector3 | null;
    camGoalTarget: THREE.Vector3 | null;
    requestRender: () => void;
    ensureLoop: () => void;
    projectLabels: () => void;
  } | null>(null);

  // 1. One-time WebGL & City Landscape initialization
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const width = Math.max(320, container.clientWidth);
    const height = Math.max(320, container.clientHeight);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setContextLost(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const canvas = renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    container.innerHTML = '';
    container.appendChild(canvas);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const handleContextRestored = () => {
      setContextLost(false);
    };
    canvas.addEventListener('webglcontextlost', handleContextLost);
    canvas.addEventListener('webglcontextrestored', handleContextRestored);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#D3E2EA');
    scene.fog = new THREE.FogExp2('#D3E2EA', 0.0135);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.25, 160);
    const initPreset = CAMERA_PRESETS.overview;
    camera.position.set(...initPreset.pos);

    const controls = new OrbitControls(camera, canvas);
    controls.target.set(...initPreset.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.maxPolarAngle = Math.PI / 2.12;
    controls.minPolarAngle = 0.12;
    controls.minDistance = 4.5;
    controls.maxDistance = 36;
    controls.update();

    const hemiLight = new THREE.HemisphereLight(0xd4e8fa, 0x9b9586, 0.95);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff1d2, 2.25);
    keyLight.position.set(16, 24, 14);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 64;
    const d = 16;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xb8d8f5, 0.6);
    rimLight.position.set(-14, 11, -15);
    scene.add(rimLight);

    const mats = createSceneMaterials(renderer, isSoftwareGl);
    const landscape = buildCityLandscape(mats, drops, shelters, vehicles);
    scene.add(landscape.group);

    const dynamicGroup = new THREE.Group();
    scene.add(dynamicGroup);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(1);

    let frameId = 0;
    let isDisposed = false;
    let renderBusy = false;
    let renderDirty = false;
    let loopRunning = false;
    let simTimeSec = 0;
    let lastClockMs = performance.now();

    function projectLabels() {
      const ctx = sceneCtxRef.current;
      if (!ctx || !showLabelsRef.current) return;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      for (const anchor of ctx.labelAnchors) {
        const el = labelElsRef.current.get(anchor.id);
        if (!el) continue;
        if (anchor.objectRef) {
          _proj.set(
            anchor.objectRef.position.x,
            anchor.objectRef.position.y + (anchor.yOffset ?? 1.15),
            anchor.objectRef.position.z
          );
        } else {
          _proj.copy(anchor.worldPos);
        }
        _proj.project(camera);
        if (_proj.z > 1 || _proj.z < -1) {
          el.style.opacity = '0';
          continue;
        }
        const sx = (_proj.x * 0.5 + 0.5) * w;
        const sy = (-_proj.y * 0.5 + 0.5) * h;
        if (sx < 20 || sx > w - 20 || sy < 16 || sy > h - 54) {
          el.style.opacity = '0';
        } else {
          el.style.opacity = '1';
          el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%)`;
        }
      }
    }

    function advanceScene(deltaSec: number) {
      const ctx = sceneCtxRef.current;
      if (!ctx) return;

      // Animate trucks, pulses, and beacons
      if (isPlayingRef.current) {
        simTimeSec += deltaSec;
        for (const av of ctx.animatedVehicles) {
          if (av.fanRotor) {
            av.fanRotor.rotation.y += deltaSec * 15;
          }
          if (av.groundCurve) {
            const u = (simTimeSec * av.speedFactor + av.phaseOffset) % 1;
            av.groundCurve.getPointAt(u, _pos);
            av.groundCurve.getTangentAt(u, _tan);
            av.group.position.set(_pos.x, 0.01, _pos.z);
            _lookTarget.set(_pos.x + _tan.x, 0.01, _pos.z + _tan.z);
            av.group.lookAt(_lookTarget);
            av.group.rotateY(-Math.PI / 2);

            for (const w of av.wheels) {
              w.rotation.z -= deltaSec * 10;
            }
          }
        }
        for (const p of ctx.animatedPulses) {
          const u = (simTimeSec * p.speed + p.phase) % 1;
          p.airCurve.getPointAt(u, _pos);
          p.mesh.position.copy(_pos);
        }
        for (const b of ctx.beaconMeshes) {
          b.rotation.y += deltaSec * 1.6;
        }
      }

      // Smooth damped Chase Cam tracking primary active truck
      if (cameraPresetRef.current === 'chase') {
        const targetVeh =
          ctx.animatedVehicles.find(
            (v) =>
              (selectedVehRef.current === 'all' || v.vehicleId === selectedVehRef.current) &&
              v.groundCurve !== null
          ) ?? ctx.animatedVehicles[0];
        if (targetVeh) {
          _chaseDesiredTarget.set(
            targetVeh.group.position.x,
            0.45,
            targetVeh.group.position.z
          );
          _chaseDesiredPos.set(
            targetVeh.group.position.x - 3.6,
            3.9,
            targetVeh.group.position.z + 5.2
          );
          const chaseLambda = 4.2;
          camera.position.x = THREE.MathUtils.damp(camera.position.x, _chaseDesiredPos.x, chaseLambda, deltaSec);
          camera.position.y = THREE.MathUtils.damp(camera.position.y, _chaseDesiredPos.y, chaseLambda, deltaSec);
          camera.position.z = THREE.MathUtils.damp(camera.position.z, _chaseDesiredPos.z, chaseLambda, deltaSec);
          controls.target.x = THREE.MathUtils.damp(controls.target.x, _chaseDesiredTarget.x, chaseLambda, deltaSec);
          controls.target.y = THREE.MathUtils.damp(controls.target.y, _chaseDesiredTarget.y, chaseLambda, deltaSec);
          controls.target.z = THREE.MathUtils.damp(controls.target.z, _chaseDesiredTarget.z, chaseLambda, deltaSec);
        }
      } else if (ctx.camGoalPos && ctx.camGoalTarget) {
        const lambda = 6.0;
        camera.position.x = THREE.MathUtils.damp(camera.position.x, ctx.camGoalPos.x, lambda, deltaSec);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, ctx.camGoalPos.y, lambda, deltaSec);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, ctx.camGoalPos.z, lambda, deltaSec);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, ctx.camGoalTarget.x, lambda, deltaSec);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, ctx.camGoalTarget.y, lambda, deltaSec);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, ctx.camGoalTarget.z, lambda, deltaSec);
        if (
          camera.position.distanceTo(ctx.camGoalPos) < 0.04 &&
          controls.target.distanceTo(ctx.camGoalTarget) < 0.04
        ) {
          camera.position.copy(ctx.camGoalPos);
          controls.target.copy(ctx.camGoalTarget);
          ctx.camGoalPos = null;
          ctx.camGoalTarget = null;
        }
      }

      controls.update();
      projectLabels();
    }

    function afterDraw(cb: () => void) {
      if (isDisposed) return;
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (isDisposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function requestRender() {
      if (isDisposed || loopRunning) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (isDisposed) return;
        renderDirty = false;
        const now = performance.now();
        const dt = Math.min(0.1, (now - lastClockMs) / 1000);
        lastClockMs = now;
        advanceScene(dt);
        renderer.render(scene, camera);
        const done = () => {
          renderBusy = false;
          if (renderDirty || sceneCtxRef.current?.camGoalPos) {
            requestRender();
          }
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }

    function tick() {
      if (isDisposed) return;
      const ctx = sceneCtxRef.current;
      const needsTick = Boolean(isPlayingRef.current || ctx?.camGoalPos);
      if (!needsTick) {
        loopRunning = false;
        return;
      }
      const now = performance.now();
      const dt = Math.min(0.08, Math.max(0.004, (now - lastClockMs) / 1000));
      lastClockMs = now;
      advanceScene(dt);
      renderer.render(scene, camera);
      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    function ensureLoop() {
      if (isDisposed) return;
      if (isPlayingRef.current || sceneCtxRef.current?.camGoalPos) {
        if (!loopRunning) {
          loopRunning = true;
          lastClockMs = performance.now();
          if (isSoftwareGl) {
            tick();
          } else {
            frameId = requestAnimationFrame(tick);
          }
        }
      } else {
        requestRender();
      }
    }

    const handleControlStart = () => {
      if (sceneCtxRef.current) {
        sceneCtxRef.current.camGoalPos = null;
        sceneCtxRef.current.camGoalTarget = null;
      }
      if (cameraPresetRef.current === 'chase') {
        setCameraPreset('overview');
      }
    };
    const handleControlChange = () => {
      requestRender();
    };
    controls.addEventListener('start', handleControlStart);
    controls.addEventListener('change', handleControlChange);

    let downX = 0;
    let downY = 0;
    let lastHoverTs = 0;

    const handlePointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
    };

    const handlePointerUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;
      const ctx = sceneCtxRef.current;
      if (!ctx) return;
      const rect = canvas.getBoundingClientRect();
      _ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      _ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(_ndc, camera);
      const hits = raycaster.intersectObjects(ctx.hitTargets, false);
      if (hits.length > 0) {
        const data = hits[0].object.userData as NodeUserData;
        if (data?.nodeKind && data?.nodeId) {
          onSelectRef.current({ kind: data.nodeKind, id: data.nodeId });
        }
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastHoverTs < 65) return;
      lastHoverTs = now;
      const ctx = sceneCtxRef.current;
      if (!ctx) return;
      const rect = canvas.getBoundingClientRect();
      _ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      _ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(_ndc, camera);
      const hits = raycaster.intersectObjects(ctx.hitTargets, false);
      if (hits.length > 0) {
        const data = hits[0].object.userData as NodeUserData;
        canvas.style.cursor = 'pointer';
        const info = hoverLookupRef.current.get(data.nodeId) ?? null;
        setHoveredInfo(info);
      } else {
        canvas.style.cursor = 'grab';
        setHoveredInfo(null);
      }
    };

    canvas.addEventListener('pointerdown', handlePointerDown);
    canvas.addEventListener('pointerup', handlePointerUp);
    canvas.addEventListener('pointermove', handlePointerMove);

    const resizeObserver = new ResizeObserver(() => {
      if (isDisposed || !mountRef.current) return;
      const nw = Math.max(320, mountRef.current.clientWidth);
      const nh = Math.max(320, mountRef.current.clientHeight);
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
      requestRender();
    });
    resizeObserver.observe(container);

    sceneCtxRef.current = {
      renderer,
      scene,
      camera,
      controls,
      keyLight,
      mats,
      staticGroup: landscape.group,
      dynamicGroup,
      hitTargets: [],
      animatedVehicles: [],
      animatedPulses: [],
      beaconMeshes: [],
      dynamicDisposables: [],
      labelAnchors: [],
      camGoalPos: null,
      camGoalTarget: null,
      requestRender,
      ensureLoop,
      projectLabels,
    };

    return () => {
      isDisposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.removeEventListener('start', handleControlStart);
      controls.removeEventListener('change', handleControlChange);
      controls.dispose();
      canvas.removeEventListener('pointerdown', handlePointerDown);
      canvas.removeEventListener('pointerup', handlePointerUp);
      canvas.removeEventListener('pointermove', handlePointerMove);
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      canvas.removeEventListener('webglcontextrestored', handleContextRestored);

      const ctx = sceneCtxRef.current;
      if (ctx) {
        for (const dItem of ctx.dynamicDisposables) dItem.dispose();
      }
      for (const dItem of landscape.disposables) dItem.dispose();
      for (const dItem of mats.disposables) dItem.dispose();
      envTex.dispose();
      renderer.dispose();
      sceneCtxRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 2. Sync dynamic atmosphere, nodes, glowing 3D route corridors, and pulses
  useEffect(() => {
    const ctx = sceneCtxRef.current;
    if (!ctx) return;

    // Heatwave vs Coastal daylight atmosphere tint
    const isHeatwave = ambientTempC >= 32;
    const skyColorHex = isHeatwave ? '#E8D6C3' : '#D3E2EA';
    (ctx.scene.background as THREE.Color).set(skyColorHex);
    if (ctx.scene.fog instanceof THREE.FogExp2) {
      ctx.scene.fog.color.set(skyColorHex);
    }
    ctx.keyLight.color.set(isHeatwave ? '#FFD199' : '#FFF1D2');

    while (ctx.dynamicGroup.children.length > 0) {
      ctx.dynamicGroup.remove(ctx.dynamicGroup.children[0]);
    }
    for (const dItem of ctx.dynamicDisposables) dItem.dispose();
    ctx.dynamicDisposables = [];
    ctx.hitTargets = [];
    ctx.animatedVehicles = [];
    ctx.animatedPulses = [];
    ctx.beaconMeshes = [];

    const newHoverMap = new Map<string, { label: string; sub: string }>();
    const anchors: LabelAnchor[] = [];

    const dropOutcomeMap = new Map<string, { spoiled: boolean; vehicle: string }>();
    for (const route of plan.routes) {
      for (const stop of route.stops) {
        if (stop.kind === 'dropoff') {
          dropOutcomeMap.set(stop.dropId, {
            spoiled: stop.spoiledOnArrival,
            vehicle: route.callSign,
          });
        }
      }
    }
    for (const rej of plan.rejectedDrops) {
      dropOutcomeMap.set(rej.dropId, { spoiled: true, vehicle: 'Spoiled / Missed' });
    }

    // Recipient Shelters
    for (const shelter of shelters) {
      const { group, localDisposables } = createShelterNodeGroup(
        shelter,
        selectedNodeId === shelter.id,
        ctx.mats
      );
      const wx = kmToWorldX(shelter.coords.x);
      const wz = kmToWorldZ(shelter.coords.y);
      group.position.set(wx, 0, wz);
      ctx.dynamicGroup.add(group);
      ctx.dynamicDisposables.push(...localDisposables);
      group.traverse((obj) => {
        if (obj.layers.isEnabled(1) && obj !== group) ctx.hitTargets.push(obj);
      });
      newHoverMap.set(shelter.id, {
        label: shelter.name,
        sub: `${shelter.capacityKg} kg shelter cap`,
      });
      anchors.push({
        id: shelter.id,
        text: shelter.name.split(' ')[0],
        kind: 'shelter',
        worldPos: new THREE.Vector3(wx, 2.2, wz),
      });
    }

    // Surplus Donor Drops
    for (const drop of drops) {
      const remMin = Math.round(computeRemainingEdibleMinutes(drop, plan.clockMin));
      const outcome = dropOutcomeMap.get(drop.id);
      const isSpoiled = outcome?.spoiled ?? remMin <= 0;
      const status: 'healthy' | 'urgent' | 'spoiled' = isSpoiled
        ? 'spoiled'
        : remMin < 55
          ? 'urgent'
          : 'healthy';

      const { group, beaconMesh, localDisposables } = createDonorNodeGroup(
        drop,
        status,
        selectedNodeId === drop.id,
        ctx.mats
      );
      const wx = kmToWorldX(drop.coords.x);
      const wz = kmToWorldZ(drop.coords.y);
      group.position.set(wx, 0, wz);
      ctx.dynamicGroup.add(group);
      ctx.dynamicDisposables.push(...localDisposables);
      ctx.beaconMeshes.push(beaconMesh);
      group.traverse((obj) => {
        if (obj.layers.isEnabled(1) && obj !== group) ctx.hitTargets.push(obj);
      });
      newHoverMap.set(drop.id, {
        label: drop.donorName,
        sub: isSpoiled
          ? `${drop.massKg} kg WASTED (${outcome?.vehicle ?? 'Expired'})`
          : `${drop.massKg} kg · ${remMin}m left · ${outcome?.vehicle ?? 'Queued'}`,
      });
      if (selectedNodeId === drop.id || status === 'spoiled') {
        anchors.push({
          id: drop.id,
          text: isSpoiled
            ? `${drop.donorName.split(' ')[0]} · Wasted`
            : drop.donorName.split(' ').slice(0, 2).join(' '),
          kind: 'drop',
          worldPos: new THREE.Vector3(wx, isSpoiled ? 2.6 : 1.9, wz),
        });
      }
    }

    // Active Route Tubes, Flowing Pulses & Composite Trucks
    const visibleRoutes =
      selectedVehicleId === 'all'
        ? plan.routes
        : plan.routes.filter((r) => r.vehicleId === selectedVehicleId);

    const routeByVeh = new Map(visibleRoutes.map((r) => [r.vehicleId, r]));
    const sharedPulseGeo = new THREE.SphereGeometry(0.11, 10, 10);
    ctx.dynamicDisposables.push(sharedPulseGeo);

    vehicles.forEach((veh, vIdx) => {
      const route = routeByVeh.get(veh.id);
      const isHighlighted = selectedVehicleId === veh.id || selectedNodeId === veh.id;

      let groundCurve: THREE.CatmullRomCurve3 | null = null;
      const depotWx = kmToWorldX(veh.depotCoords.x);
      const depotWz = kmToWorldZ(veh.depotCoords.y);

      if (route && route.stops.length > 0 && veh.active) {
        const airPts: THREE.Vector3[] = [new THREE.Vector3(depotWx, 0.45, depotWz)];
        const groundPts: THREE.Vector3[] = [new THREE.Vector3(depotWx, 0.01, depotWz)];

        let prevX = depotWx;
        let prevZ = depotWz;
        for (const stop of route.stops) {
          const sx = kmToWorldX(stop.coords.x);
          const sz = kmToWorldZ(stop.coords.y);
          const midX = (prevX + sx) * 0.5;
          const midZ = (prevZ + sz) * 0.5;
          const span = Math.hypot(sx - prevX, sz - prevZ);
          const archY = Math.min(2.05, 0.62 + span * 0.13);

          airPts.push(new THREE.Vector3(midX, archY, midZ));
          airPts.push(new THREE.Vector3(sx, 0.45, sz));
          groundPts.push(new THREE.Vector3(sx, 0.01, sz));

          prevX = sx;
          prevZ = sz;
        }

        const airCurve = new THREE.CatmullRomCurve3(airPts, false, 'catmullrom', 0.35);
        const tubeGeo = new THREE.TubeGeometry(
          airCurve,
          Math.max(24, route.stops.length * 16),
          isHighlighted ? 0.085 : 0.058,
          8,
          false
        );
        const tubeMat = new THREE.MeshStandardMaterial({
          color: route.color,
          emissive: route.color,
          emissiveIntensity: isHighlighted ? 0.45 : 0.25,
          roughness: 0.28,
          metalness: 0.12,
          transparent: true,
          opacity: selectedVehicleId === 'all' ? 0.88 : 0.98,
        });
        const tubeMesh = new THREE.Mesh(tubeGeo, tubeMat);
        ctx.dynamicGroup.add(tubeMesh);
        ctx.dynamicDisposables.push(tubeGeo, tubeMat);

        // Two luminous food-flow beads gliding along the elevated corridor
        const pulseMat = new THREE.MeshBasicMaterial({ color: '#FFFFFF' });
        ctx.dynamicDisposables.push(pulseMat);
        for (let pi = 0; pi < 2; pi++) {
          const pulseMesh = new THREE.Mesh(sharedPulseGeo, pulseMat);
          ctx.dynamicGroup.add(pulseMesh);
          ctx.animatedPulses.push({
            mesh: pulseMesh,
            airCurve,
            phase: pi * 0.5 + (vIdx * 0.19),
            speed: 0.14,
          });
        }

        groundCurve = new THREE.CatmullRomCurve3(groundPts, false, 'catmullrom', 0.2);
      }

      const { group, fanRotor, wheels, localDisposables } = createRescueVehicleGroup(
        veh,
        ctx.mats,
        isHighlighted
      );
      group.position.set(depotWx, 0.01, depotWz);
      ctx.dynamicGroup.add(group);
      ctx.dynamicDisposables.push(...localDisposables);
      group.traverse((obj) => {
        if (obj.layers.isEnabled(1) && obj !== group) ctx.hitTargets.push(obj);
      });

      ctx.animatedVehicles.push({
        vehicleId: veh.id,
        group,
        groundCurve,
        fanRotor,
        wheels,
        speedFactor: 0.072 + (veh.speedKmh - 24) * 0.002,
        phaseOffset: (vIdx * 0.27) % 1,
      });

      newHoverMap.set(veh.id, {
        label: veh.callSign,
        sub: veh.active
          ? `${route?.rescuedMassKg ?? 0} kg saved · ${route?.totalDistanceKm ?? 0} km`
          : 'Offline',
      });
      if (veh.active && (selectedVehicleId === 'all' || selectedVehicleId === veh.id)) {
        anchors.push({
          id: veh.id,
          text: veh.callSign,
          kind: 'vehicle',
          worldPos: new THREE.Vector3(depotWx, 1.05, depotWz),
          objectRef: group,
          yOffset: 1.08,
        });
      }
    });

    hoverLookupRef.current = newHoverMap;
    ctx.labelAnchors = anchors;
    setLabelAnchors(anchors);
    ctx.ensureLoop();
  }, [drops, vehicles, shelters, plan, ambientTempC, selectedVehicleId, selectedNodeId]);

  // 3. Re-project HTML labels & wake render loop immediately on DOM commit
  useEffect(() => {
    const ctx = sceneCtxRef.current;
    if (!ctx) return;
    ctx.controls.update();
    ctx.projectLabels();
    ctx.renderer.render(ctx.scene, ctx.camera);
    ctx.ensureLoop();
  }, [isPlaying, showLabels, labelAnchors]);

  const handleSelectCameraPreset = (presetId: CameraPresetId) => {
    setCameraPreset(presetId);
    const ctx = sceneCtxRef.current;
    if (!ctx) return;
    if (presetId !== 'chase') {
      const p = CAMERA_PRESETS[presetId];
      ctx.camGoalPos = new THREE.Vector3(...p.pos);
      ctx.camGoalTarget = new THREE.Vector3(...p.target);
    } else {
      ctx.camGoalPos = null;
      ctx.camGoalTarget = null;
    }
    ctx.ensureLoop();
  };

  return (
    <div
      data-testid="dispatch-route-map"
      className="relative w-full overflow-hidden rounded-[4px] border border-[#DCDCD4] bg-[#D3E2EA]"
    >
      {/* Full-stage 3D WebGL viewport */}
      <div className="relative h-[400px] sm:h-[560px] lg:h-[620px] w-full">
        {contextLost ? (
          <div className="flex h-full w-full flex-col items-center justify-center bg-[#F4F4F0] p-6 text-center">
            <p className="font-display text-sm font-bold text-[#141615]">
              3D City View Unavailable
            </p>
            <p className="mt-1 max-w-sm text-xs text-[#5C605D]">
              WebGL context was paused by the browser. Open the Route List or Food Drops tab to manage active dispatches.
            </p>
          </div>
        ) : (
          <div
            ref={mountRef}
            className="h-full w-full"
            aria-label="Interactive 3D city food rescue viewport"
          />
        )}

        {/* Projected architectural node labels */}
        {!contextLost && showLabels && (
          <div
            ref={labelContainerRef}
            className="pointer-events-none absolute inset-0 overflow-hidden z-10"
            aria-hidden="true"
          >
            {labelAnchors.map((a) => (
              <div
                key={a.id}
                ref={(el) => {
                  if (el) labelElsRef.current.set(a.id, el);
                  else labelElsRef.current.delete(a.id);
                }}
                style={{ opacity: 0 }}
                className={`absolute left-0 top-0 whitespace-nowrap rounded-[2px] border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                  a.kind === 'shelter'
                    ? 'border-[#141615]/30 bg-[#141615]/90 text-[#FFFFFF]'
                    : a.kind === 'vehicle'
                      ? 'border-[#14532D]/40 bg-[#FFFFFF]/95 text-[#14532D]'
                      : 'border-[#B91C1C]/60 bg-[#FEF2F2]/95 text-[#B91C1C]'
                }`}
              >
                {a.text}
              </div>
            ))}
          </div>
        )}

        {/* Hover node tooltip */}
        {hoveredInfo && !contextLost && (
          <div className="pointer-events-none absolute left-3 top-3 z-20 rounded-[3px] border border-[#DCDCD4] bg-[#FFFFFF]/95 px-2.5 py-1.5">
            <p className="text-xs font-bold text-[#141615]">{hoveredInfo.label}</p>
            <p className="font-mono text-[11px] text-[#5C605D]">{hoveredInfo.sub}</p>
          </div>
        )}

        {/* Collapsible bottom-center camera & motion dock */}
        {!contextLost && (
          <div className="pointer-events-none absolute bottom-3 left-1/2 z-20 flex -translate-x-1/2 flex-col items-center gap-1.5 max-w-[96%]">
            <button
              type="button"
              onClick={() => setHudCollapsed((c) => !c)}
              className="pointer-events-auto inline-flex items-center gap-1 rounded-[3px] border border-[#DCDCD4] bg-[#FFFFFF]/95 px-2.5 py-0.5 text-[10px] font-semibold text-[#141615] hover:bg-[#F4F4F0] whitespace-nowrap"
            >
              {hudCollapsed ? (
                <>
                  <ChevronUp className="h-3 w-3" aria-hidden="true" />
                  <span>Show Camera Dock</span>
                </>
              ) : (
                <>
                  <ChevronDown className="h-3 w-3" aria-hidden="true" />
                  <span>Hide Camera Dock</span>
                </>
              )}
            </button>

            {!hudCollapsed && (
              <div
                role="toolbar"
                aria-label="3D viewport camera and playback controls"
                className="pointer-events-auto flex items-center gap-1 overflow-x-auto max-w-full rounded-[4px] border border-[#2D312E] bg-[#141615]/95 px-2 py-1 text-[11px] text-[#FFFFFF]"
              >
                <span className="hidden sm:inline-flex items-center px-1 text-[#A3A8A4]">
                  <Camera className="h-3 w-3" aria-hidden="true" />
                </span>
                {(Object.keys(CAMERA_PRESETS) as CameraPresetId[]).map((pid) => (
                  <button
                    key={pid}
                    type="button"
                    onClick={() => handleSelectCameraPreset(pid)}
                    aria-pressed={cameraPreset === pid}
                    className={`rounded-[2px] px-2 py-1 font-medium transition-colors whitespace-nowrap shrink-0 ${
                      cameraPreset === pid
                        ? 'bg-[#14532D] text-[#FFFFFF]'
                        : 'text-[#D6DAD6] hover:bg-[#2A2D2B] hover:text-[#FFFFFF]'
                    }`}
                  >
                    {CAMERA_PRESETS[pid].label}
                  </button>
                ))}

                <span className="mx-0.5 h-3.5 w-px bg-[#383C39] shrink-0" aria-hidden="true" />

                <button
                  type="button"
                  onClick={() => setIsPlaying((p) => !p)}
                  aria-pressed={isPlaying}
                  className="inline-flex items-center gap-1 rounded-[2px] px-2 py-1 font-medium text-[#D6DAD6] hover:bg-[#2A2D2B] hover:text-[#FFFFFF] whitespace-nowrap shrink-0"
                >
                  {isPlaying ? (
                    <>
                      <Pause className="h-3 w-3" aria-hidden="true" />
                      <span>Pause</span>
                    </>
                  ) : (
                    <>
                      <Play className="h-3 w-3" aria-hidden="true" />
                      <span>Play</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setShowLabels((l) => !l)}
                  aria-pressed={showLabels}
                  className={`inline-flex items-center gap-1 rounded-[2px] px-2 py-1 font-medium whitespace-nowrap shrink-0 ${
                    showLabels
                      ? 'bg-[#2A2D2B] text-[#FFFFFF]'
                      : 'text-[#9CA29E] hover:bg-[#2A2D2B] hover:text-[#FFFFFF]'
                  }`}
                >
                  <Tag className="h-3 w-3" aria-hidden="true" />
                  <span>Labels</span>
                </button>

                {onToggleManifestDrawer && (
                  <>
                    <span className="mx-0.5 h-3.5 w-px bg-[#383C39] shrink-0" aria-hidden="true" />
                    <button
                      type="button"
                      onClick={onToggleManifestDrawer}
                      aria-expanded={showManifestDrawer}
                      className={`inline-flex items-center gap-1 rounded-[2px] px-2 py-1 font-medium whitespace-nowrap shrink-0 ${
                        showManifestDrawer
                          ? 'bg-[#14532D] text-[#FFFFFF]'
                          : 'text-[#D6DAD6] hover:bg-[#2A2D2B] hover:text-[#FFFFFF]'
                      }`}
                    >
                      <List className="h-3 w-3" aria-hidden="true" />
                      <span>Routes</span>
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Crisp self-explanatory legend bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#DCDCD4] bg-[#FFFFFF] px-4 py-2 text-[11px] text-[#5C605D]">
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#16A34A]" aria-hidden="true" />
            Fresh Pickup
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#F59E0B]" aria-hidden="true" />
            About to Spoil
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#EF4444]" aria-hidden="true" />
            Wasted Food
          </span>
          <span className="inline-flex items-center gap-1.5">
            <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
              <polygon points="5,1 9,9 1,9" fill="#141615" />
            </svg>
            Food Pantry Hub
          </span>
        </div>
        <span className="font-mono tabular-nums text-[#5C605D]">
          Drag to orbit · Scroll to zoom · Click any building or van
        </span>
      </div>
    </div>
  );
}
