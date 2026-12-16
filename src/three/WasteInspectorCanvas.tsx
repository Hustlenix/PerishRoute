import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Camera,
  ChevronDown,
  ChevronUp,
  Layers,
  RotateCw,
} from 'lucide-react';
import type { FoodCategory } from '../engine/types';
import {
  createFoodItemAssembly,
  createInspectorStudioBase,
  createSortingBinAssembly,
  type BinAssembly,
  type FoodAssembly,
  type InspectorBinKind,
  type InspectorPartData,
} from './inspectorModels';

export type InspectorCameraPreset = 'studio' | 'closeup' | 'top';

interface WasteInspectorCanvasProps {
  binKind: InspectorBinKind;
  category: FoodCategory;
  donorName: string;
  itemSummary: string;
  freshnessPct: number;
  isSpoiled: boolean;
  isSortedInside: boolean;
  onToggleSortedInside: () => void;
  onInspectPart?: (part: InspectorPartData | null) => void;
}

const CAMERA_PRESETS: Record<
  InspectorCameraPreset,
  { label: string; pos: [number, number, number]; target: [number, number, number] }
> = {
  studio: { label: 'Studio', pos: [2.85, 2.55, 4.45], target: [0.1, 0.85, 0] },
  closeup: { label: 'Close-Up', pos: [0.75, 1.65, 2.75], target: [-0.22, 0.72, 0.05] },
  top: { label: 'Top', pos: [0.05, 4.4, 1.05], target: [0, 0.6, 0] },
};

// Scratch matrix & vector (zero GC in render loop)
const _ndc = new THREE.Vector2();
const _mat4 = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();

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

export function WasteInspectorCanvas({
  binKind,
  category,
  donorName,
  itemSummary,
  freshnessPct,
  isSpoiled,
  isSortedInside,
  onToggleSortedInside,
  onInspectPart,
}: WasteInspectorCanvasProps) {
  const mountRef = useRef<HTMLDivElement>(null);

  const [cameraPreset, setCameraPreset] = useState<InspectorCameraPreset>('studio');
  const [lidOpen, setLidOpen] = useState<boolean>(true);
  const [explodeFactor, setExplodeFactor] = useState<number>(0);
  const [autoSpin, setAutoSpin] = useState<boolean>(false);
  const [dockCollapsed, setDockCollapsed] = useState<boolean>(false);
  const [contextLost, setContextLost] = useState<boolean>(false);
  const [hoveredPart, setHoveredPart] = useState<InspectorPartData | null>(null);

  const lidOpenRef = useRef(lidOpen);
  lidOpenRef.current = lidOpen;
  const explodeRef = useRef(explodeFactor);
  explodeRef.current = explodeFactor;
  const sortedRef = useRef(isSortedInside);
  sortedRef.current = isSortedInside;
  const autoSpinRef = useRef(autoSpin);
  autoSpinRef.current = autoSpin;

  const onToggleSortRef = useRef(onToggleSortedInside);
  onToggleSortRef.current = onToggleSortedInside;
  const onInspectPartRef = useRef(onInspectPart);
  onInspectPartRef.current = onInspectPart;

  const ctxRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    turntableGroup: THREE.Group;
    anisotropy: number;
    isSoftwareGl: boolean;
    bin: BinAssembly | null;
    food: FoodAssembly | null;
    hitTargets: THREE.Object3D[];
    dynamicDisposables: Array<{ dispose: () => void }>;
    lidCurAngle: number;
    explodeCur: number;
    sortCur: number;
    camGoalPos: THREE.Vector3 | null;
    camGoalTarget: THREE.Vector3 | null;
    wake: () => void;
  } | null>(null);

  // Sync lid open smoothly when sorting item inside/out
  useEffect(() => {
    if (isSortedInside) {
      setLidOpen(true);
    }
    ctxRef.current?.wake();
  }, [isSortedInside]);

  // 1. One-time Studio WebGL Setup
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const width = Math.max(300, container.clientWidth);
    const height = Math.max(260, container.clientHeight);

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
    renderer.toneMappingExposure = 1.08;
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

    const handleLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const handleRestored = () => setContextLost(false);
    canvas.addEventListener('webglcontextlost', handleLost);
    canvas.addEventListener('webglcontextrestored', handleRestored);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#E6E8E1');
    scene.fog = new THREE.FogExp2('#E6E8E1', 0.042);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 45);
    const p0 = CAMERA_PRESETS.studio;
    camera.position.set(...p0.pos);

    const controls = new OrbitControls(camera, canvas);
    controls.target.set(...p0.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.minDistance = 1.8;
    controls.maxDistance = 7.2;
    controls.maxPolarAngle = Math.PI / 2.05;
    controls.minPolarAngle = 0.18;
    controls.update();

    // 3-Point Studio Lighting Rig
    const hemi = new THREE.HemisphereLight(0xedf4fa, 0x9c988c, 0.9);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff2dc, 2.35);
    keyLight.position.set(4.5, 6.8, 4.2);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 20;
    const d = 3.8;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xc4ddf5, 0.85);
    rimLight.position.set(-4.2, 3.2, -4.5);
    scene.add(rimLight);

    // Seamless matte studio floor extending into horizon fog
    const floorGeo = new THREE.PlaneGeometry(36, 36);
    floorGeo.rotateX(-Math.PI / 2);
    const floorMat = new THREE.MeshStandardMaterial({
      color: '#E1E4DC',
      roughness: 0.92,
      metalness: 0.02,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.receiveShadow = true;
    scene.add(floor);

    const anisotropy = renderer.capabilities.getMaxAnisotropy();
    const turntableGroup = new THREE.Group();
    scene.add(turntableGroup);

    const base = createInspectorStudioBase(anisotropy);
    turntableGroup.add(base.group);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(1);

    let frameId = 0;
    let isDisposed = false;
    let loopActive = false;
    let renderBusy = false;
    let renderDirty = false;
    let lastClockMs = performance.now();
    let elapsedSec = 0;

    function applyKinematics(dt: number): boolean {
      const ctx = ctxRef.current;
      if (!ctx) return false;
      let moving = false;

      // 1. Lid hinge damping
      const targetLid = lidOpenRef.current ? -1.78 : 0;
      if (Math.abs(ctx.lidCurAngle - targetLid) > 0.004) {
        ctx.lidCurAngle = THREE.MathUtils.damp(ctx.lidCurAngle, targetLid, 8.5, dt);
        moving = true;
      } else {
        ctx.lidCurAngle = targetLid;
      }

      // 2. Exploded view damping
      const targetExplode = explodeRef.current;
      if (Math.abs(ctx.explodeCur - targetExplode) > 0.004) {
        ctx.explodeCur = THREE.MathUtils.damp(ctx.explodeCur, targetExplode, 7.5, dt);
        moving = true;
      } else {
        ctx.explodeCur = targetExplode;
      }

      // 3. Sort drop-in damping (0 = resting on plinth beside bin, 1 = inside bin)
      const targetSort = sortedRef.current ? 1 : 0;
      if (Math.abs(ctx.sortCur - targetSort) > 0.004) {
        ctx.sortCur = THREE.MathUtils.damp(ctx.sortCur, targetSort, 6.2, dt);
        moving = true;
      } else {
        ctx.sortCur = targetSort;
      }

      if (ctx.bin) {
        ctx.bin.lidPivot.rotation.x = ctx.lidCurAngle;
        ctx.bin.lidPivot.position.y = 1.22 + ctx.explodeCur * 0.58;
        ctx.bin.plaqueGroup.position.z = ctx.explodeCur * 0.42;
        ctx.bin.cryoCoilMesh.position.y = 1.05 + ctx.explodeCur * 0.25;
      }

      if (ctx.food) {
        // Parabolic lift arc as food travels from plinth right side (x=+0.92) into bin center (x=-0.52)
        const u = ctx.sortCur;
        const arcLift = Math.sin(u * Math.PI) * 1.48;
        const fx = THREE.MathUtils.lerp(0.92, -0.52, u);
        const fy = 0.142 + THREE.MathUtils.lerp(0, 0.22, u) + arcLift;
        ctx.food.root.position.set(fx, fy, 0);
        ctx.food.root.scale.setScalar(THREE.MathUtils.lerp(1.0, 0.86, u));

        // Explode separates food hero above wooden crate
        ctx.food.heroFoodGroup.position.y = ctx.explodeCur * 0.52;

        // Subtle rising thermal/spore particle bobbing when spoiled/low freshness
        if (ctx.food.sporeMesh.visible) {
          elapsedSec += dt;
          const count = ctx.food.sporeMesh.count;
          for (let i = 0; i < count; i++) {
            ctx.food.sporeMesh.getMatrixAt(i, _mat4);
            _mat4.decompose(_pos, _quat, _scale);
            const a = (i / count) * Math.PI * 2 + elapsedSec * 0.45;
            const rad = 0.09 + (i % 4) * 0.07;
            _pos.set(
              Math.cos(a) * rad,
              0.36 + ((elapsedSec * 0.28 + i * 0.13) % 0.65),
              Math.sin(a) * rad
            );
            _mat4.compose(_pos, _quat, _scale);
            ctx.food.sporeMesh.setMatrixAt(i, _mat4);
          }
          ctx.food.sporeMesh.instanceMatrix.needsUpdate = true;
        }
      }

      if (autoSpinRef.current) {
        turntableGroup.rotation.y += dt * 0.42;
        moving = true;
      }

      if (ctx.camGoalPos && ctx.camGoalTarget) {
        const lambda = 6.5;
        camera.position.x = THREE.MathUtils.damp(camera.position.x, ctx.camGoalPos.x, lambda, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, ctx.camGoalPos.y, lambda, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, ctx.camGoalPos.z, lambda, dt);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, ctx.camGoalTarget.x, lambda, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, ctx.camGoalTarget.y, lambda, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, ctx.camGoalTarget.z, lambda, dt);
        if (
          camera.position.distanceTo(ctx.camGoalPos) < 0.025 &&
          controls.target.distanceTo(ctx.camGoalTarget) < 0.025
        ) {
          camera.position.copy(ctx.camGoalPos);
          controls.target.copy(ctx.camGoalTarget);
          ctx.camGoalPos = null;
          ctx.camGoalTarget = null;
        } else {
          moving = true;
        }
      }

      controls.update();
      return moving || Boolean(ctx.food?.sporeMesh.visible && !isSoftwareGl);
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
      if (isDisposed || loopActive) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (isDisposed) return;
        renderDirty = false;
        const now = performance.now();
        const dt = Math.min(0.08, Math.max(0.004, (now - lastClockMs) / 1000));
        lastClockMs = now;
        const stillMoving = applyKinematics(dt);
        renderer.render(scene, camera);
        const done = () => {
          renderBusy = false;
          if (renderDirty || stillMoving) {
            if (stillMoving) wake();
            else requestRender();
          }
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }

    function tick() {
      if (isDisposed) return;
      const now = performance.now();
      const dt = Math.min(0.08, Math.max(0.004, (now - lastClockMs) / 1000));
      lastClockMs = now;
      const stillMoving = applyKinematics(dt);
      renderer.render(scene, camera);
      if (!stillMoving) {
        loopActive = false;
        return;
      }
      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    }

    function wake() {
      if (isDisposed) return;
      if (!loopActive) {
        loopActive = true;
        lastClockMs = performance.now();
        if (isSoftwareGl) tick();
        else frameId = requestAnimationFrame(tick);
      } else {
        requestRender();
      }
    }

    const onControlStart = () => {
      if (ctxRef.current) {
        ctxRef.current.camGoalPos = null;
        ctxRef.current.camGoalTarget = null;
      }
    };
    const onControlChange = () => {
      if (!loopActive) requestRender();
    };
    controls.addEventListener('start', onControlStart);
    controls.addEventListener('change', onControlChange);

    let downX = 0;
    let downY = 0;
    let lastHoverTs = 0;

    const onPointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
    };

    const onPointerUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;
      const ctx = ctxRef.current;
      if (!ctx) return;
      const rect = canvas.getBoundingClientRect();
      _ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      _ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(_ndc, camera);
      const hits = raycaster.intersectObjects(ctx.hitTargets, false);
      if (hits.length > 0) {
        const part = hits[0].object.userData as InspectorPartData;
        onInspectPartRef.current?.(part);
        if (part.partId === 'bin_lid') {
          setLidOpen((o) => !o);
          ctx.wake();
        } else {
          onToggleSortRef.current();
        }
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastHoverTs < 65) return;
      lastHoverTs = now;
      const ctx = ctxRef.current;
      if (!ctx) return;
      const rect = canvas.getBoundingClientRect();
      _ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      _ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(_ndc, camera);
      const hits = raycaster.intersectObjects(ctx.hitTargets, false);
      if (hits.length > 0) {
        canvas.style.cursor = 'pointer';
        setHoveredPart(hits[0].object.userData as InspectorPartData);
      } else {
        canvas.style.cursor = 'grab';
        setHoveredPart(null);
      }
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointermove', onPointerMove);

    const resizeObserver = new ResizeObserver(() => {
      if (isDisposed || !mountRef.current) return;
      const nw = Math.max(300, mountRef.current.clientWidth);
      const nh = Math.max(260, mountRef.current.clientHeight);
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
      if (!loopActive) requestRender();
    });
    resizeObserver.observe(container);

    ctxRef.current = {
      renderer,
      scene,
      camera,
      controls,
      turntableGroup,
      anisotropy,
      isSoftwareGl,
      bin: null,
      food: null,
      hitTargets: [],
      dynamicDisposables: [],
      lidCurAngle: -1.78,
      explodeCur: 0,
      sortCur: 0,
      camGoalPos: null,
      camGoalTarget: null,
      wake,
    };

    return () => {
      isDisposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.removeEventListener('start', onControlStart);
      controls.removeEventListener('change', onControlChange);
      controls.dispose();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('webglcontextlost', handleLost);
      canvas.removeEventListener('webglcontextrestored', handleRestored);

      const ctx = ctxRef.current;
      if (ctx) {
        for (const dItem of ctx.dynamicDisposables) dItem.dispose();
      }
      for (const dItem of base.disposables) dItem.dispose();
      floorGeo.dispose();
      floorMat.dispose();
      envTex.dispose();
      renderer.dispose();
      ctxRef.current = null;
    };
  }, []);

  // 2. Rebuild Bin + Food Item Heroes when selected item, bin type, or freshness changes
  useEffect(() => {
    const ctx = ctxRef.current;
    if (!ctx) return;

    if (ctx.bin) {
      ctx.turntableGroup.remove(ctx.bin.root);
    }
    if (ctx.food) {
      ctx.turntableGroup.remove(ctx.food.root);
    }
    for (const dItem of ctx.dynamicDisposables) {
      dItem.dispose();
    }
    ctx.dynamicDisposables = [];
    ctx.hitTargets = [];

    const bin = createSortingBinAssembly(binKind, ctx.anisotropy, ctx.isSoftwareGl);
    bin.root.position.set(-0.52, 0.142, 0);
    ctx.turntableGroup.add(bin.root);
    ctx.bin = bin;
    ctx.hitTargets.push(...bin.hitProxies);
    ctx.dynamicDisposables.push(...bin.disposables);

    const food = createFoodItemAssembly(
      category,
      donorName,
      itemSummary,
      isSpoiled ? Math.min(28, freshnessPct) : freshnessPct,
      ctx.anisotropy
    );
    food.root.position.set(0.92, 0.142, 0);
    ctx.turntableGroup.add(food.root);
    ctx.food = food;
    ctx.hitTargets.push(food.hitProxy);
    ctx.dynamicDisposables.push(...food.disposables);

    ctx.renderer.render(ctx.scene, ctx.camera);
    ctx.wake();
  }, [binKind, category, donorName, itemSummary, freshnessPct, isSpoiled]);

  const handleSelectCamera = (preset: InspectorCameraPreset) => {
    setCameraPreset(preset);
    const ctx = ctxRef.current;
    if (!ctx) return;
    const p = CAMERA_PRESETS[preset];
    ctx.camGoalPos = new THREE.Vector3(...p.pos);
    ctx.camGoalTarget = new THREE.Vector3(...p.target);
    ctx.wake();
  };

  return (
    <div
      data-testid="waste-inspector-canvas"
      className="relative w-full overflow-hidden rounded-[4px] border border-[#DCDCD4] bg-[#E6E8E1]"
    >
      <div className="relative h-[340px] sm:h-[400px] w-full">
        {contextLost ? (
          <div className="flex h-full w-full flex-col items-center justify-center bg-[#F4F4F0] p-6 text-center">
            <p className="font-display text-sm font-bold text-[#141615]">
              3D Item Inspector Paused
            </p>
            <p className="mt-1 max-w-sm text-xs text-[#5C605D]">
              WebGL context was temporarily paused by the browser.
            </p>
          </div>
        ) : (
          <div
            ref={mountRef}
            className="h-full w-full"
            aria-label="Interactive 3D bin and surplus waste item inspector"
          />
        )}

        {/* Top-left hover tooltip when raycasting bin or food */}
        {hoveredPart && !contextLost && (
          <div className="pointer-events-none absolute left-3 top-3 z-20 rounded-[3px] border border-[#DCDCD4] bg-[#FFFFFF]/95 px-2.5 py-1.5">
            <p className="text-xs font-bold text-[#141615]">{hoveredPart.title}</p>
            <p className="font-mono text-[11px] text-[#5C605D]">{hoveredPart.subtitle}</p>
          </div>
        )}

        {/* Collapsible bottom-center 3D inspector controls dock */}
        {!contextLost && (
          <div className="pointer-events-none absolute bottom-3 left-1/2 z-20 flex -translate-x-1/2 flex-col items-center gap-1.5 max-w-[96%]">
            <button
              type="button"
              onClick={() => setDockCollapsed((c) => !c)}
              className="pointer-events-auto inline-flex items-center gap-1 rounded-[3px] border border-[#DCDCD4] bg-[#FFFFFF]/95 px-2.5 py-0.5 text-[10px] font-semibold text-[#141615] hover:bg-[#F4F4F0] whitespace-nowrap"
            >
              {dockCollapsed ? (
                <>
                  <ChevronUp className="h-3 w-3" aria-hidden="true" />
                  <span>Show Inspector Controls</span>
                </>
              ) : (
                <>
                  <ChevronDown className="h-3 w-3" aria-hidden="true" />
                  <span>Hide Controls</span>
                </>
              )}
            </button>

            {!dockCollapsed && (
              <div
                role="toolbar"
                aria-label="3D bin and item inspector controls"
                className="pointer-events-auto flex items-center gap-1.5 overflow-x-auto max-w-full rounded-[4px] border border-[#2D312E] bg-[#141615]/95 px-2.5 py-1.5 text-[11px] text-[#FFFFFF]"
              >
                <span className="hidden sm:inline-flex items-center px-0.5 text-[#A3A8A4]">
                  <Camera className="h-3 w-3" aria-hidden="true" />
                </span>
                {(Object.keys(CAMERA_PRESETS) as InspectorCameraPreset[]).map((pid) => (
                  <button
                    key={pid}
                    type="button"
                    onClick={() => handleSelectCamera(pid)}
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
                  onClick={() => {
                    setLidOpen((o) => !o);
                    ctxRef.current?.wake();
                  }}
                  aria-pressed={lidOpen}
                  className={`rounded-[2px] px-2 py-1 font-medium whitespace-nowrap shrink-0 ${
                    lidOpen
                      ? 'bg-[#2A2D2B] text-[#FFFFFF]'
                      : 'text-[#D6DAD6] hover:bg-[#2A2D2B] hover:text-[#FFFFFF]'
                  }`}
                >
                  {lidOpen ? 'Close Lid' : 'Open Lid'}
                </button>

                <button
                  type="button"
                  onClick={onToggleSortedInside}
                  aria-pressed={isSortedInside}
                  className={`inline-flex items-center gap-1 rounded-[2px] px-2 py-1 font-semibold whitespace-nowrap shrink-0 ${
                    isSortedInside
                      ? 'bg-[#14532D] text-[#FFFFFF]'
                      : 'bg-[#2A2D2B] text-[#FFFFFF] hover:bg-[#383C39]'
                  }`}
                >
                  {isSortedInside ? (
                    <>
                      <ArrowUpFromLine className="h-3 w-3" aria-hidden="true" />
                      <span>Lift Out</span>
                    </>
                  ) : (
                    <>
                      <ArrowDownToLine className="h-3 w-3" aria-hidden="true" />
                      <span>Drop in Bin</span>
                    </>
                  )}
                </button>

                <span className="mx-0.5 h-3.5 w-px bg-[#383C39] shrink-0" aria-hidden="true" />

                <label className="inline-flex items-center gap-1.5 text-[11px] text-[#D6DAD6] whitespace-nowrap shrink-0">
                  <Layers className="h-3 w-3 text-[#A3A8A4]" aria-hidden="true" />
                  <span>Explode</span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={explodeFactor}
                    aria-label="Exploded view separation"
                    onChange={(e) => {
                      setExplodeFactor(Number(e.target.value));
                      ctxRef.current?.wake();
                    }}
                    className="h-1 w-16 accent-[#22C55E] cursor-pointer"
                  />
                </label>

                <button
                  type="button"
                  onClick={() => {
                    setAutoSpin((s) => !s);
                    ctxRef.current?.wake();
                  }}
                  aria-pressed={autoSpin}
                  className={`inline-flex items-center gap-1 rounded-[2px] px-2 py-1 font-medium whitespace-nowrap shrink-0 ${
                    autoSpin
                      ? 'bg-[#2A2D2B] text-[#FFFFFF]'
                      : 'text-[#9CA29E] hover:bg-[#2A2D2B] hover:text-[#FFFFFF]'
                  }`}
                >
                  <RotateCw className="h-3 w-3" aria-hidden="true" />
                  <span>Spin</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
