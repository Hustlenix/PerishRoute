import * as THREE from 'three';
import type { FoodCategory } from '../engine/types';

export type InspectorBinKind = 'cryo_cold' | 'hot_hold' | 'pantry_dry' | 'landfill_waste';

export interface InspectorPartData {
  partId: 'bin_body' | 'bin_lid' | 'food_item';
  title: string;
  subtitle: string;
}

export interface BinAssembly {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  lidPivot: THREE.Group;
  plaqueGroup: THREE.Group;
  cryoCoilMesh: THREE.Mesh;
  hitProxies: THREE.Object3D[];
  disposables: Array<{ dispose: () => void }>;
}

export interface FoodAssembly {
  root: THREE.Group;
  crateGroup: THREE.Group;
  heroFoodGroup: THREE.Group;
  sporeMesh: THREE.InstancedMesh;
  hitProxy: THREE.Mesh;
  disposables: Array<{ dispose: () => void }>;
}

const BIN_THEMES: Record<
  InspectorBinKind,
  {
    title: string;
    shortCode: string;
    tempLabel: string;
    bodyColor: string;
    lidColor: string;
    accentColor: string;
    interiorGlow: string;
  }
> = {
  cryo_cold: {
    title: 'Cryo Cold-Chain Bin',
    shortCode: 'CRYO · 4°C',
    tempLabel: 'Active Chilled Hold',
    bodyColor: '#E8EFF5',
    lidColor: '#1E3A5F',
    accentColor: '#0284C7',
    interiorGlow: '#7DD3FC',
  },
  hot_hold: {
    title: 'Insulated Hot-Hold Tote',
    shortCode: 'HOT · 63°C',
    tempLabel: 'Thermal Meal Bay',
    bodyColor: '#373532',
    lidColor: '#B45309',
    accentColor: '#F59E0B',
    interiorGlow: '#FBBF24',
  },
  pantry_dry: {
    title: 'Dry Pantry Rescue Crate',
    shortCode: 'DRY · 20°C',
    tempLabel: 'Ventilated Shelf Bin',
    bodyColor: '#ECECE4',
    lidColor: '#14532D',
    accentColor: '#16A34A',
    interiorGlow: '#86EFAC',
  },
  landfill_waste: {
    title: 'Spoiled Waste & Compost Bin',
    shortCode: 'WASTE · CO2e',
    tempLabel: 'Spoiled / Landfill Stream',
    bodyColor: '#2B2525',
    lidColor: '#991B1B',
    accentColor: '#EF4444',
    interiorGlow: '#F87171',
  },
};

function createBinPlaqueTexture(
  kind: InspectorBinKind,
  anisotropy: number
): THREE.CanvasTexture {
  const theme = BIN_THEMES[kind];
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, 512, 256);

    ctx.fillStyle = theme.lidColor;
    ctx.fillRect(0, 0, 512, 76);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 34px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(theme.shortCode, 256, 38);

    ctx.fillStyle = '#141615';
    ctx.font = 'bold 32px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(theme.title, 256, 138);

    ctx.fillStyle = '#5C605D';
    ctx.font = '500 24px "Public Sans", sans-serif';
    ctx.fillText(theme.tempLabel, 256, 192);

    ctx.strokeStyle = theme.accentColor;
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, 504, 248);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

function createWoodCrateTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#C8A377';
    ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = 'rgba(92, 62, 34, 0.16)';
    for (let y = 0; y < 256; y += 32) {
      ctx.fillRect(0, y, 256, 4);
    }
    for (let i = 0; i < 65; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,245,230,0.08)' : 'rgba(80,50,20,0.07)';
      ctx.fillRect(0, (i * 19) % 256, 256, 2);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

export function createInspectorStudioBase(anisotropy: number): {
  group: THREE.Group;
  disposables: Array<{ dispose: () => void }>;
} {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  // Lathe stepped circular studio turntable plinth
  const plinthPts = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(2.35, 0),
    new THREE.Vector2(2.35, 0.05),
    new THREE.Vector2(2.24, 0.11),
    new THREE.Vector2(2.14, 0.11),
    new THREE.Vector2(2.14, 0.14),
    new THREE.Vector2(0, 0.14),
  ];
  const plinthGeo = new THREE.LatheGeometry(plinthPts, 48);
  const plinthMat = new THREE.MeshStandardMaterial({
    color: '#DFDFD7',
    roughness: 0.68,
    metalness: 0.08,
  });
  const plinth = new THREE.Mesh(plinthGeo, plinthMat);
  plinth.receiveShadow = true;
  plinth.castShadow = true;
  group.add(plinth);
  disposables.push(plinthGeo, plinthMat);

  // Brushed stainless trim ring around turntable
  const ringGeo = new THREE.TorusGeometry(2.19, 0.022, 12, 64);
  ringGeo.rotateX(Math.PI / 2);
  const ringMat = new THREE.MeshStandardMaterial({
    color: '#9BA3A0',
    roughness: 0.22,
    metalness: 0.86,
  });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.position.y = 0.135;
  group.add(ring);
  disposables.push(ringGeo, ringMat);

  // Subtle calibration grid disc on plinth top (polygonOffset prevents z-fighting)
  const gridCanvas = document.createElement('canvas');
  gridCanvas.width = 512;
  gridCanvas.height = 512;
  const gctx = gridCanvas.getContext('2d');
  if (gctx) {
    gctx.fillStyle = '#EAEBE4';
    gctx.fillRect(0, 0, 512, 512);
    gctx.strokeStyle = 'rgba(20, 22, 21, 0.09)';
    gctx.lineWidth = 2;
    for (let i = 0; i <= 512; i += 32) {
      gctx.beginPath();
      gctx.moveTo(i, 0);
      gctx.lineTo(i, 512);
      gctx.stroke();
      gctx.beginPath();
      gctx.moveTo(0, i);
      gctx.lineTo(512, i);
      gctx.stroke();
    }
    gctx.strokeStyle = 'rgba(20, 83, 45, 0.18)';
    gctx.lineWidth = 3;
    gctx.beginPath();
    gctx.arc(256, 256, 200, 0, Math.PI * 2);
    gctx.stroke();
  }
  const gridTex = new THREE.CanvasTexture(gridCanvas);
  gridTex.colorSpace = THREE.SRGBColorSpace;
  gridTex.anisotropy = anisotropy;
  const discGeo = new THREE.CircleGeometry(2.12, 48);
  discGeo.rotateX(-Math.PI / 2);
  const discMat = new THREE.MeshStandardMaterial({
    map: gridTex,
    roughness: 0.78,
    metalness: 0.02,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const disc = new THREE.Mesh(discGeo, discMat);
  disc.position.y = 0.142;
  disc.receiveShadow = true;
  group.add(disc);
  disposables.push(gridTex, discGeo, discMat);

  // Soft radial contact shadow under the turntable
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 256;
  shadowCanvas.height = 256;
  const sctx = shadowCanvas.getContext('2d');
  if (sctx) {
    const grad = sctx.createRadialGradient(128, 128, 28, 128, 128, 126);
    grad.addColorStop(0, 'rgba(15, 20, 18, 0.34)');
    grad.addColorStop(0.65, 'rgba(15, 20, 18, 0.12)');
    grad.addColorStop(1, 'rgba(15, 20, 18, 0)');
    sctx.fillStyle = grad;
    sctx.fillRect(0, 0, 256, 256);
  }
  const shadowTex = new THREE.CanvasTexture(shadowCanvas);
  const shadowGeo = new THREE.PlaneGeometry(5.6, 5.6);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
  });
  const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
  shadowPlane.position.y = 0.004;
  group.add(shadowPlane);
  disposables.push(shadowTex, shadowGeo, shadowMat);

  return { group, disposables };
}

/**
 * 9-part composite procedural Smart Rescue / Waste Sorting Bin
 * grounded at local Y=0 with articulated hinged lid and transparent window.
 */
export function createSortingBinAssembly(
  kind: InspectorBinKind,
  anisotropy: number,
  isSoftwareGl: boolean
): BinAssembly {
  const theme = BIN_THEMES[kind];
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  const lidPivot = new THREE.Group();
  const plaqueGroup = new THREE.Group();
  const hitProxies: THREE.Object3D[] = [];
  const disposables: Array<{ dispose: () => void }> = [];

  root.add(bodyGroup);

  const bodyMat = new THREE.MeshStandardMaterial({
    color: theme.bodyColor,
    roughness: 0.42,
    metalness: kind === 'cryo_cold' ? 0.25 : 0.1,
  });
  const lidMat = new THREE.MeshStandardMaterial({
    color: theme.lidColor,
    roughness: 0.34,
    metalness: 0.18,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: '#A5AEAC',
    roughness: 0.2,
    metalness: 0.88,
  });
  const bumperMat = new THREE.MeshStandardMaterial({
    color: '#1E211F',
    roughness: 0.88,
    metalness: 0.04,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: '#E6F4FA',
    roughness: 0.08,
    metalness: 0.0,
    transmission: isSoftwareGl ? 0 : 0.82,
    transparent: true,
    opacity: isSoftwareGl ? 0.36 : 0.92,
    ior: 1.49,
    thickness: 0.15,
    depthWrite: false,
  });
  const coilMat = new THREE.MeshStandardMaterial({
    color: theme.accentColor,
    emissive: theme.interiorGlow,
    emissiveIntensity: 0.38,
    roughness: 0.25,
    metalness: 0.4,
  });
  disposables.push(bodyMat, lidMat, steelMat, bumperMat, glassMat, coilMat);

  // 1. Rubberized bottom bumper base (grounded y = 0..0.1)
  const baseShape = new THREE.Shape();
  const bw = 0.64;
  const bd = 0.52;
  const r = 0.08;
  baseShape.moveTo(-bw + r, -bd);
  baseShape.lineTo(bw - r, -bd);
  baseShape.quadraticCurveTo(bw, -bd, bw, -bd + r);
  baseShape.lineTo(bw, bd - r);
  baseShape.quadraticCurveTo(bw, bd, bw - r, bd);
  baseShape.lineTo(-bw + r, bd);
  baseShape.quadraticCurveTo(-bw, bd, -bw, bd - r);
  baseShape.lineTo(-bw, -bd + r);
  baseShape.quadraticCurveTo(-bw, -bd, -bw + r, -bd);
  const baseGeo = new THREE.ExtrudeGeometry(baseShape, {
    depth: 0.09,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.02,
    bevelSegments: 2,
  });
  baseGeo.rotateX(-Math.PI / 2);
  const baseMesh = new THREE.Mesh(baseGeo, bumperMat);
  baseMesh.position.y = 0.02;
  baseMesh.castShadow = true;
  baseMesh.receiveShadow = true;
  bodyGroup.add(baseMesh);
  disposables.push(baseGeo);

  // 2. Hollow Bin Shell (Floor + Left/Right/Back Walls + Upper Collar so dropped items sit inside!)
  const wallFloorGeo = new THREE.BoxGeometry(1.18, 0.08, 0.96);
  const wallFloor = new THREE.Mesh(wallFloorGeo, bodyMat);
  wallFloor.position.y = 0.14;
  wallFloor.receiveShadow = true;
  bodyGroup.add(wallFloor);

  const sideWallGeo = new THREE.BoxGeometry(0.09, 1.06, 0.96);
  const leftWall = new THREE.Mesh(sideWallGeo, bodyMat);
  leftWall.position.set(-0.55, 0.67, 0);
  leftWall.castShadow = true;
  leftWall.receiveShadow = true;
  const rightWall = new THREE.Mesh(sideWallGeo, bodyMat);
  rightWall.position.set(0.55, 0.67, 0);
  rightWall.castShadow = true;
  rightWall.receiveShadow = true;

  const backWallGeo = new THREE.BoxGeometry(1.18, 1.06, 0.09);
  const backWall = new THREE.Mesh(backWallGeo, bodyMat);
  backWall.position.set(0, 0.67, -0.44);
  backWall.castShadow = true;
  backWall.receiveShadow = true;

  // Lower front apron + clear cryo inspection window
  const frontApronGeo = new THREE.BoxGeometry(1.06, 0.44, 0.08);
  const frontApron = new THREE.Mesh(frontApronGeo, bodyMat);
  frontApron.position.set(0, 0.36, 0.44);
  frontApron.castShadow = true;

  const frontWindowGeo = new THREE.BoxGeometry(0.96, 0.52, 0.04);
  const frontWindow = new THREE.Mesh(frontWindowGeo, glassMat);
  frontWindow.position.set(0, 0.84, 0.44);
  frontWindow.renderOrder = 2;

  // Upper Rim Collar (4 open perimeter frame bars so top opening is truly hollow)
  const rimSideGeo = new THREE.BoxGeometry(0.11, 0.08, 1.02);
  const rimFrontBackGeo = new THREE.BoxGeometry(1.24, 0.08, 0.11);
  const rimLeft = new THREE.Mesh(rimSideGeo, bumperMat);
  rimLeft.position.set(-0.565, 1.18, 0);
  rimLeft.castShadow = true;
  const rimRight = new THREE.Mesh(rimSideGeo, bumperMat);
  rimRight.position.set(0.565, 1.18, 0);
  rimRight.castShadow = true;
  const rimFront = new THREE.Mesh(rimFrontBackGeo, bumperMat);
  rimFront.position.set(0, 1.18, 0.455);
  rimFront.castShadow = true;
  const rimBack = new THREE.Mesh(rimFrontBackGeo, bumperMat);
  rimBack.position.set(0, 1.18, -0.455);
  rimBack.castShadow = true;

  bodyGroup.add(leftWall, rightWall, backWall, frontApron, frontWindow, rimLeft, rimRight, rimFront, rimBack);
  disposables.push(
    wallFloorGeo,
    sideWallGeo,
    backWallGeo,
    frontApronGeo,
    frontWindowGeo,
    rimSideGeo,
    rimFrontBackGeo
  );

  // 3. Structural Corner Ribs + Brushed Stainless Carry Handles
  const ribGeo = new THREE.BoxGeometry(0.06, 0.98, 0.14);
  for (const sx of [-0.59, 0.59]) {
    for (const sz of [-0.26, 0.26]) {
      const rib = new THREE.Mesh(ribGeo, steelMat);
      rib.position.set(sx, 0.65, sz);
      bodyGroup.add(rib);
    }
  }
  const handleGeo = new THREE.TorusGeometry(0.11, 0.022, 8, 20, Math.PI);
  for (const sx of [-0.61, 0.61]) {
    const handle = new THREE.Mesh(handleGeo, steelMat);
    handle.position.set(sx, 0.92, 0);
    handle.rotation.z = sx < 0 ? Math.PI / 2 : -Math.PI / 2;
    handle.rotation.x = Math.PI / 2;
    bodyGroup.add(handle);
  }
  disposables.push(ribGeo, handleGeo);

  // 4. Interior Thermal/Cryo Coil Strip
  const coilGeo = new THREE.CylinderGeometry(0.035, 0.035, 0.92, 14);
  coilGeo.rotateZ(Math.PI / 2);
  const cryoCoilMesh = new THREE.Mesh(coilGeo, coilMat);
  cryoCoilMesh.position.set(0, 1.05, -0.35);
  bodyGroup.add(cryoCoilMesh);
  disposables.push(coilGeo);

  // 5. Front Embossed Sorting Plaque (separates slightly in exploded view)
  const plaqueTex = createBinPlaqueTexture(kind, anisotropy);
  const plaqueMat = new THREE.MeshStandardMaterial({
    map: plaqueTex,
    roughness: 0.45,
    metalness: 0.08,
  });
  const plaqueGeo = new THREE.BoxGeometry(0.76, 0.36, 0.03);
  const plaqueMesh = new THREE.Mesh(plaqueGeo, plaqueMat);
  plaqueMesh.position.set(0, 0.37, 0.50);
  plaqueGroup.add(plaqueMesh);
  root.add(plaqueGroup);
  disposables.push(plaqueTex, plaqueMat, plaqueGeo);

  // 6. Articulated Hinged Lid (pivoted along rear rim edge z = -0.48, y = 1.22)
  lidPivot.position.set(0, 1.22, -0.48);
  root.add(lidPivot);

  const lidDeckGeo = new THREE.BoxGeometry(1.26, 0.09, 1.04);
  const lidDeck = new THREE.Mesh(lidDeckGeo, lidMat);
  lidDeck.position.set(0, 0.045, 0.48);
  lidDeck.castShadow = true;
  lidPivot.add(lidDeck);

  const lidCapGeo = new THREE.BoxGeometry(0.96, 0.06, 0.72);
  const lidCap = new THREE.Mesh(lidCapGeo, lidMat);
  lidCap.position.set(0, 0.11, 0.48);
  lidCap.castShadow = true;
  lidPivot.add(lidCap);

  const latchGeo = new THREE.BoxGeometry(0.28, 0.06, 0.07);
  const latch = new THREE.Mesh(latchGeo, steelMat);
  latch.position.set(0, 0.04, 1.01);
  lidPivot.add(latch);

  const hingeBarGeo = new THREE.CylinderGeometry(0.032, 0.032, 0.88, 12);
  hingeBarGeo.rotateZ(Math.PI / 2);
  const hingeBar = new THREE.Mesh(hingeBarGeo, steelMat);
  hingeBar.position.set(0, 0, 0);
  lidPivot.add(hingeBar);
  disposables.push(lidDeckGeo, lidCapGeo, latchGeo, hingeBarGeo);

  // Layer-1 Clickable Hit Proxies
  const bodyProxyGeo = new THREE.BoxGeometry(1.36, 1.18, 1.12);
  const proxyMat = new THREE.MeshBasicMaterial({ visible: false });
  const bodyProxy = new THREE.Mesh(bodyProxyGeo, proxyMat);
  bodyProxy.position.set(0, 0.6, 0);
  bodyProxy.layers.set(1);
  bodyProxy.userData = {
    partId: 'bin_body',
    title: theme.title,
    subtitle: `${theme.shortCode} · Click to toggle sort drop`,
  } satisfies InspectorPartData;
  bodyGroup.add(bodyProxy);
  hitProxies.push(bodyProxy);

  const lidProxyGeo = new THREE.BoxGeometry(1.32, 0.24, 1.1);
  const lidProxy = new THREE.Mesh(lidProxyGeo, proxyMat);
  lidProxy.position.set(0, 0.08, 0.48);
  lidProxy.layers.set(1);
  lidProxy.userData = {
    partId: 'bin_lid',
    title: `${theme.title} Lid`,
    subtitle: 'Click to open or seal bin lid',
  } satisfies InspectorPartData;
  lidPivot.add(lidProxy);
  hitProxies.push(lidProxy);
  disposables.push(bodyProxyGeo, lidProxyGeo, proxyMat);

  return {
    root,
    bodyGroup,
    lidPivot,
    plaqueGroup,
    cryoCoilMesh,
    hitProxies,
    disposables,
  };
}

/**
 * Composite 5–9 part hero food batch assembly tailored by FoodCategory,
 * with real-time freshness/spoilage color shift & instanced thermal/methane particles.
 */
export function createFoodItemAssembly(
  category: FoodCategory,
  donorName: string,
  itemSummary: string,
  freshnessPct: number,
  anisotropy: number
): FoodAssembly {
  const root = new THREE.Group();
  const crateGroup = new THREE.Group();
  const heroFoodGroup = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  root.add(crateGroup, heroFoodGroup);

  // Spoilage tint factor: 0 = vibrant fresh (>=70%), 1 = visibly spoiled (<35%)
  const spoilFactor = THREE.MathUtils.clamp((75 - freshnessPct) / 45, 0, 1);
  const freshAccent = new THREE.Color('#2E8B57');
  const spoiledTint = new THREE.Color('#7B6652');

  const woodTex = createWoodCrateTexture(anisotropy);
  const crateMat = new THREE.MeshStandardMaterial({
    map: woodTex,
    roughness: 0.78,
    metalness: 0.02,
  });
  const basePlateGeo = new THREE.BoxGeometry(0.68, 0.05, 0.56);
  const basePlate = new THREE.Mesh(basePlateGeo, crateMat);
  basePlate.position.y = 0.025;
  basePlate.castShadow = true;
  basePlate.receiveShadow = true;
  crateGroup.add(basePlate);

  const railSideGeo = new THREE.BoxGeometry(0.04, 0.14, 0.56);
  const railFrontGeo = new THREE.BoxGeometry(0.68, 0.14, 0.04);
  for (const sx of [-0.32, 0.32]) {
    const r = new THREE.Mesh(railSideGeo, crateMat);
    r.position.set(sx, 0.09, 0);
    r.castShadow = true;
    crateGroup.add(r);
  }
  for (const sz of [-0.26, 0.26]) {
    const r = new THREE.Mesh(railFrontGeo, crateMat);
    r.position.set(0, 0.09, sz);
    r.castShadow = true;
    crateGroup.add(r);
  }
  disposables.push(woodTex, crateMat, basePlateGeo, railSideGeo, railFrontGeo);

  if (category === 'dairy_cold') {
    // Lathe Chilled Milk Jug + Yogurt Tub + Blue Cryo Gel Pack
    const jugPts = [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(0.14, 0),
      new THREE.Vector2(0.15, 0.22),
      new THREE.Vector2(0.09, 0.34),
      new THREE.Vector2(0.05, 0.39),
      new THREE.Vector2(0.05, 0.44),
      new THREE.Vector2(0, 0.44),
    ];
    const jugGeo = new THREE.LatheGeometry(jugPts, 24);
    const jugColor = new THREE.Color('#F8FAFC').lerp(new THREE.Color('#D7D2BE'), spoilFactor * 0.65);
    const jugMat = new THREE.MeshStandardMaterial({
      color: jugColor,
      roughness: 0.28 + spoilFactor * 0.3,
      metalness: 0.05,
    });
    const jug = new THREE.Mesh(jugGeo, jugMat);
    jug.position.set(-0.14, 0.05, 0.02);
    jug.castShadow = true;

    const capGeo = new THREE.CylinderGeometry(0.056, 0.056, 0.04, 16);
    const capMat = new THREE.MeshStandardMaterial({
      color: spoilFactor > 0.6 ? '#B91C1C' : '#0284C7',
      roughness: 0.35,
      metalness: 0.1,
    });
    const cap = new THREE.Mesh(capGeo, capMat);
    cap.position.set(-0.14, 0.50, 0.02);

    const tubGeo = new THREE.CylinderGeometry(0.12, 0.095, 0.22, 20);
    const tub = new THREE.Mesh(tubGeo, jugMat);
    tub.position.set(0.15, 0.16, -0.04);
    tub.castShadow = true;

    const lidGeo = new THREE.CylinderGeometry(0.125, 0.125, 0.03, 20);
    const lid = new THREE.Mesh(lidGeo, capMat);
    lid.position.set(0.15, 0.28, -0.04);

    const gelGeo = new THREE.BoxGeometry(0.24, 0.045, 0.16);
    const gelMat = new THREE.MeshStandardMaterial({
      color: '#38BDF8',
      roughness: 0.18,
      metalness: 0.12,
    });
    const gel = new THREE.Mesh(gelGeo, gelMat);
    gel.position.set(0.12, 0.075, 0.14);

    heroFoodGroup.add(jug, cap, tub, lid, gel);
    disposables.push(jugGeo, jugMat, capGeo, capMat, tubGeo, lidGeo, gelGeo, gelMat);
  } else if (category === 'hot_prepared') {
    // Foil Catering Banquet Tray + Braised Food Mound + Steel Dome Lid + Handles
    const panGeo = new THREE.BoxGeometry(0.54, 0.16, 0.40);
    const foilMat = new THREE.MeshStandardMaterial({
      color: '#CBD5E1',
      roughness: 0.22,
      metalness: 0.88,
    });
    const pan = new THREE.Mesh(panGeo, foilMat);
    pan.position.y = 0.13;
    pan.castShadow = true;

    const rimGeo = new THREE.BoxGeometry(0.58, 0.025, 0.44);
    const rim = new THREE.Mesh(rimGeo, foilMat);
    rim.position.y = 0.215;

    const foodColor = new THREE.Color('#D97706').lerp(new THREE.Color('#5C4D42'), spoilFactor);
    const foodMat = new THREE.MeshStandardMaterial({
      color: foodColor,
      roughness: 0.72,
      metalness: 0.02,
    });
    const foodGeo = new THREE.BoxGeometry(0.49, 0.05, 0.35);
    const foodMound = new THREE.Mesh(foodGeo, foodMat);
    foodMound.position.y = 0.21;

    // Angled steel banquet dome cover lifted slightly on top
    const domeGeo = new THREE.CylinderGeometry(0.18, 0.23, 0.11, 4);
    domeGeo.rotateY(Math.PI / 4);
    domeGeo.scale(1.18, 1, 0.88);
    const dome = new THREE.Mesh(domeGeo, foilMat);
    dome.position.set(0, 0.29, 0);
    dome.castShadow = true;

    const knobGeo = new THREE.CylinderGeometry(0.03, 0.025, 0.045, 14);
    const knobMat = new THREE.MeshStandardMaterial({ color: '#141615', roughness: 0.8 });
    const knob = new THREE.Mesh(knobGeo, knobMat);
    knob.position.set(0, 0.36, 0);

    heroFoodGroup.add(pan, rim, foodMound, dome, knob);
    disposables.push(panGeo, foilMat, rimGeo, foodMat, foodGeo, domeGeo, knobGeo, knobMat);
  } else if (category === 'fresh_produce') {
    // Orchard Tomatoes, Apples & Leafy Greens inside Crate
    const tomatoColor = new THREE.Color('#DC2626').lerp(spoiledTint, spoilFactor);
    const appleColor = new THREE.Color('#65A30D').lerp(spoiledTint, spoilFactor);
    const leafColor = freshAccent.clone().lerp(new THREE.Color('#6E6444'), spoilFactor);

    const tomMat = new THREE.MeshStandardMaterial({
      color: tomatoColor,
      roughness: 0.24 + spoilFactor * 0.5,
      metalness: 0.04,
    });
    const appMat = new THREE.MeshStandardMaterial({
      color: appleColor,
      roughness: 0.32 + spoilFactor * 0.45,
      metalness: 0.02,
    });
    const leafMat = new THREE.MeshStandardMaterial({
      color: leafColor,
      roughness: 0.78,
      metalness: 0.0,
    });

    const sphereGeo = new THREE.SphereGeometry(0.095, 16, 14);
    const offsets: Array<[number, number, number, boolean]> = [
      [-0.17, 0.14, -0.08, true],
      [0.02, 0.15, -0.1, false],
      [0.18, 0.14, -0.05, true],
      [-0.12, 0.15, 0.1, false],
      [0.08, 0.15, 0.11, true],
      [-0.02, 0.26, 0.01, true],
      [0.14, 0.25, 0.03, false],
    ];
    for (const [ox, oy, oz, isTom] of offsets) {
      const fruit = new THREE.Mesh(sphereGeo, isTom ? tomMat : appMat);
      fruit.position.set(ox, oy, oz);
      fruit.castShadow = true;
      heroFoodGroup.add(fruit);
    }

    const leafGeo = new THREE.DodecahedronGeometry(0.11, 0);
    for (const [lx, ly, lz] of [
      [-0.18, 0.23, 0.04],
      [0.0, 0.22, -0.14],
    ] as const) {
      const leaf = new THREE.Mesh(leafGeo, leafMat);
      leaf.position.set(lx, ly, lz);
      leaf.scale.set(1.2, 0.65, 1.0);
      heroFoodGroup.add(leaf);
    }
    disposables.push(tomMat, appMat, leafMat, sphereGeo, leafGeo);
  } else if (category === 'bakery_ambient') {
    // Artisan Sourdough Boule + 2 Baguettes
    const crustColor = new THREE.Color('#C47A35').lerp(new THREE.Color('#6B665D'), spoilFactor);
    const breadMat = new THREE.MeshStandardMaterial({
      color: crustColor,
      roughness: 0.85,
      metalness: 0.0,
    });
    const bouleGeo = new THREE.SphereGeometry(0.19, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.56);
    bouleGeo.scale(1.12, 0.85, 0.94);
    const boule = new THREE.Mesh(bouleGeo, breadMat);
    boule.position.set(-0.11, 0.05, 0.02);
    boule.castShadow = true;

    const bagGeo = new THREE.CapsuleGeometry(0.052, 0.34, 6, 12);
    bagGeo.rotateZ(Math.PI / 2);
    const bag1 = new THREE.Mesh(bagGeo, breadMat);
    bag1.position.set(0.12, 0.10, -0.10);
    bag1.rotation.y = 0.42;
    bag1.castShadow = true;

    const bag2 = new THREE.Mesh(bagGeo, breadMat);
    bag2.position.set(0.14, 0.10, 0.08);
    bag2.rotation.y = 0.28;
    bag2.castShadow = true;

    heroFoodGroup.add(boule, bag1, bag2);
    disposables.push(breadMat, bouleGeo, bagGeo);
  } else {
    // Dry Pantry: Sealed Steel Cans + Grain Sack
    const canGeo = new THREE.CylinderGeometry(0.085, 0.085, 0.22, 18);
    const canMat = new THREE.MeshStandardMaterial({
      color: '#B8C2C7',
      roughness: 0.24,
      metalness: 0.86,
    });
    const labelBandGeo = new THREE.CylinderGeometry(0.087, 0.087, 0.13, 18);
    const labelMat = new THREE.MeshStandardMaterial({
      color: '#14532D',
      roughness: 0.55,
      metalness: 0.05,
    });
    for (const [cx, cz] of [
      [-0.17, -0.09],
      [-0.17, 0.11],
      [0.03, -0.10],
    ] as const) {
      const can = new THREE.Mesh(canGeo, canMat);
      can.position.set(cx, 0.16, cz);
      can.castShadow = true;
      const band = new THREE.Mesh(labelBandGeo, labelMat);
      band.position.set(cx, 0.16, cz);
      heroFoodGroup.add(can, band);
    }

    const sackGeo = new THREE.DodecahedronGeometry(0.17, 1);
    sackGeo.scale(1.0, 1.25, 0.85);
    const sackMat = new THREE.MeshStandardMaterial({
      color: '#C7B493',
      roughness: 0.92,
      metalness: 0.0,
    });
    const sack = new THREE.Mesh(sackGeo, sackMat);
    sack.position.set(0.16, 0.22, 0.06);
    sack.castShadow = true;
    heroFoodGroup.add(sack);
    disposables.push(canGeo, canMat, labelBandGeo, labelMat, sackGeo, sackMat);
  }

  // Instanced rising thermal / methane spoilage indicator particles (visible when freshness low)
  const sporeCount = 24;
  const sporeGeo = new THREE.IcosahedronGeometry(0.022, 0);
  const sporeMat = new THREE.MeshStandardMaterial({
    color: spoilFactor > 0.5 ? '#EF4444' : '#F59E0B',
    emissive: spoilFactor > 0.5 ? '#DC2626' : '#D97706',
    emissiveIntensity: 0.45,
    roughness: 0.4,
    transparent: true,
    opacity: spoilFactor > 0.15 ? 0.78 : 0.0,
  });
  const sporeMesh = new THREE.InstancedMesh(sporeGeo, sporeMat, sporeCount);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < sporeCount; i++) {
    const a = (i / sporeCount) * Math.PI * 2;
    const rad = 0.08 + (i % 4) * 0.075;
    dummy.position.set(Math.cos(a) * rad, 0.34 + (i % 6) * 0.09, Math.sin(a) * rad);
    dummy.scale.setScalar(0.7 + (i % 3) * 0.25);
    dummy.updateMatrix();
    sporeMesh.setMatrixAt(i, dummy.matrix);
  }
  sporeMesh.instanceMatrix.needsUpdate = true;
  sporeMesh.computeBoundingSphere();
  sporeMesh.visible = freshnessPct < 52;
  heroFoodGroup.add(sporeMesh);
  disposables.push(sporeGeo, sporeMat);

  // Layer-1 Hit Proxy
  const hitGeo = new THREE.BoxGeometry(0.74, 0.58, 0.62);
  const hitMat = new THREE.MeshBasicMaterial({ visible: false });
  const hitProxy = new THREE.Mesh(hitGeo, hitMat);
  hitProxy.position.set(0, 0.28, 0);
  hitProxy.layers.set(1);
  hitProxy.userData = {
    partId: 'food_item',
    title: donorName,
    subtitle: `${itemSummary} · ${Math.round(freshnessPct)}% fresh`,
  } satisfies InspectorPartData;
  root.add(hitProxy);
  disposables.push(hitGeo, hitMat);

  return {
    root,
    crateGroup,
    heroFoodGroup,
    sporeMesh,
    hitProxy,
    disposables,
  };
}
