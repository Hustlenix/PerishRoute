import * as THREE from 'three';

export interface SceneMaterialLibrary {
  terrainMat: THREE.MeshStandardMaterial;
  parkMat: THREE.MeshStandardMaterial;
  roadMat: THREE.MeshStandardMaterial;
  roadMarkingMat: THREE.MeshStandardMaterial;
  waterMat: THREE.MeshPhysicalMaterial;
  seawallMat: THREE.MeshStandardMaterial;
  buildingMat: THREE.MeshStandardMaterial;
  glassTowerMat: THREE.MeshPhysicalMaterial;
  roofTrimMat: THREE.MeshStandardMaterial;
  treeTrunkMat: THREE.MeshStandardMaterial;
  treeCanopyMat: THREE.MeshStandardMaterial;
  contactShadowMat: THREE.MeshBasicMaterial;
  chromeMat: THREE.MeshStandardMaterial;
  tireRubberMat: THREE.MeshStandardMaterial;
  cabGlassMat: THREE.MeshPhysicalMaterial;
  shelterStoneMat: THREE.MeshStandardMaterial;
  shelterRoofMat: THREE.MeshStandardMaterial;
  cryoAccentMat: THREE.MeshStandardMaterial;
  hotAccentMat: THREE.MeshStandardMaterial;
  healthyMat: THREE.MeshStandardMaterial;
  urgentMat: THREE.MeshStandardMaterial;
  spoiledMat: THREE.MeshStandardMaterial;
  spoiledBeamMat: THREE.MeshBasicMaterial;
  disposables: Array<{ dispose: () => void }>;
}

function createGroundGridTexture(maxAniso: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Crisp sunlit architectural concrete & park plaza base
  ctx.fillStyle = '#E5E7E1';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 4000; i++) {
    const x = Math.abs((Math.sin(i * 12.9898) * 43758.5453) % 1) * size;
    const y = Math.abs((Math.sin(i * 78.233) * 19341.123) % 1) * size;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(170,175,165,0.14)' : 'rgba(255,255,255,0.2)';
    ctx.fillRect(x, y, 2, 2);
  }

  ctx.strokeStyle = 'rgba(120, 128, 122, 0.2)';
  ctx.lineWidth = 2;
  const step = size / 4;
  for (let i = 0; i <= 4; i++) {
    const p = i * step;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(14, 14);
  tex.anisotropy = maxAniso;
  return tex;
}

function createMicroBumpTexture(maxAniso: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 3600; i++) {
    const px = Math.abs((Math.sin(i * 41.3) * 19432.1) % 1) * size;
    const py = Math.abs((Math.sin(i * 93.7) * 53214.7) % 1) * size;
    const shade = i % 3 === 0 ? 155 : 105;
    ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
    ctx.fillRect(px, py, 2, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(18, 18);
  tex.anisotropy = maxAniso;
  return tex;
}

function createAsphaltTexture(maxAniso: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#363B39';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 2500; i++) {
    const px = Math.abs((Math.sin(i * 17.7) * 28411.9) % 1) * size;
    const py = Math.abs((Math.sin(i * 63.1) * 41129.3) % 1) * size;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.05)' : 'rgba(10,12,12,0.18)';
    ctx.fillRect(px, py, 2, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 1);
  tex.anisotropy = maxAniso;
  return tex;
}

function createWindowFacadeTexture(maxAniso: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#DCE2DB';
  ctx.fillRect(0, 0, size, size);

  // Clean modern architectural window grid
  for (let y = 12; y < size - 8; y += 28) {
    for (let x = 10; x < size - 8; x += 24) {
      const lit = (x + y) % 5 === 0;
      ctx.fillStyle = lit ? '#F7E7B4' : '#4C6B7C';
      ctx.fillRect(x, y, 14, 18);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(18, 22, 20, 0.56)');
  grad.addColorStop(0.55, 'rgba(18, 22, 20, 0.24)');
  grad.addColorStop(1, 'rgba(18, 22, 20, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createSceneMaterials(
  renderer: THREE.WebGLRenderer,
  isSoftwareGl: boolean
): SceneMaterialLibrary {
  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  const groundTex = createGroundGridTexture(maxAniso);
  const bumpTex = createMicroBumpTexture(maxAniso);
  const asphaltTex = createAsphaltTexture(maxAniso);
  const facadeTex = createWindowFacadeTexture(maxAniso);
  const shadowTex = createContactShadowTexture();

  const terrainMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: groundTex,
    bumpMap: bumpTex,
    bumpScale: 0.02,
    roughness: 0.88,
    metalness: 0.02,
  });

  const parkMat = new THREE.MeshStandardMaterial({
    color: 0x6ea074,
    roughness: 0.9,
    metalness: 0.0,
  });

  const roadMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: asphaltTex,
    bumpMap: bumpTex,
    bumpScale: 0.015,
    roughness: 0.76,
    metalness: 0.05,
  });

  const roadMarkingMat = new THREE.MeshStandardMaterial({
    color: 0xf7f5ec,
    roughness: 0.6,
    metalness: 0.0,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const waterMat = new THREE.MeshPhysicalMaterial({
    color: 0x1b5c7e,
    roughness: 0.14,
    metalness: 0.16,
    clearcoat: 0.9,
    clearcoatRoughness: 0.1,
    bumpMap: bumpTex,
    bumpScale: 0.022,
  });

  const seawallMat = new THREE.MeshStandardMaterial({
    color: 0xd0cfc6,
    roughness: 0.78,
    metalness: 0.06,
  });

  const buildingMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: facadeTex,
    bumpMap: bumpTex,
    bumpScale: 0.015,
    roughness: 0.65,
    metalness: 0.12,
  });

  const glassTowerMat = new THREE.MeshPhysicalMaterial({
    color: 0x5c8da8,
    roughness: 0.14,
    metalness: 0.55,
    clearcoat: 0.85,
    clearcoatRoughness: 0.12,
  });

  const roofTrimMat = new THREE.MeshStandardMaterial({
    color: 0x4b5450,
    roughness: 0.42,
    metalness: 0.35,
  });

  const treeTrunkMat = new THREE.MeshStandardMaterial({
    color: 0x6c5643,
    roughness: 0.9,
    metalness: 0.0,
  });

  const treeCanopyMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.78,
    metalness: 0.02,
  });

  const contactShadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.88,
  });

  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xd8dfe3,
    roughness: 0.2,
    metalness: 0.9,
  });

  const tireRubberMat = new THREE.MeshStandardMaterial({
    color: 0x1b1e1d,
    roughness: 0.88,
    metalness: 0.04,
  });

  const cabGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0x193142,
    roughness: 0.08,
    metalness: 0.15,
    clearcoat: 1.0,
    transparent: true,
    opacity: isSoftwareGl ? 0.55 : 0.72,
    transmission: isSoftwareGl ? 0 : 0.35,
    ior: 1.5,
  });

  const shelterStoneMat = new THREE.MeshStandardMaterial({
    color: 0xf9f8f2,
    roughness: 0.72,
    metalness: 0.04,
  });

  const shelterRoofMat = new THREE.MeshStandardMaterial({
    color: 0x1a2220,
    roughness: 0.38,
    metalness: 0.42,
  });

  const cryoAccentMat = new THREE.MeshStandardMaterial({
    color: 0x0ea5e9,
    emissive: 0x0369a1,
    emissiveIntensity: 0.45,
    roughness: 0.22,
    metalness: 0.35,
  });

  const hotAccentMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xb45309,
    emissiveIntensity: 0.4,
    roughness: 0.28,
    metalness: 0.3,
  });

  const healthyMat = new THREE.MeshStandardMaterial({
    color: 0x16a34a,
    emissive: 0x14532d,
    emissiveIntensity: 0.35,
    roughness: 0.3,
    metalness: 0.12,
  });

  const urgentMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xb45309,
    emissiveIntensity: 0.5,
    roughness: 0.28,
    metalness: 0.15,
  });

  const spoiledMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0x991b1b,
    emissiveIntensity: 0.65,
    roughness: 0.3,
    metalness: 0.1,
  });

  const spoiledBeamMat = new THREE.MeshBasicMaterial({
    color: 0xef4444,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const disposables = [
    groundTex,
    bumpTex,
    asphaltTex,
    facadeTex,
    shadowTex,
    terrainMat,
    parkMat,
    roadMat,
    roadMarkingMat,
    waterMat,
    seawallMat,
    buildingMat,
    glassTowerMat,
    roofTrimMat,
    treeTrunkMat,
    treeCanopyMat,
    contactShadowMat,
    chromeMat,
    tireRubberMat,
    cabGlassMat,
    shelterStoneMat,
    shelterRoofMat,
    cryoAccentMat,
    hotAccentMat,
    healthyMat,
    urgentMat,
    spoiledMat,
    spoiledBeamMat,
  ];

  return {
    terrainMat,
    parkMat,
    roadMat,
    roadMarkingMat,
    waterMat,
    seawallMat,
    buildingMat,
    glassTowerMat,
    roofTrimMat,
    treeTrunkMat,
    treeCanopyMat,
    contactShadowMat,
    chromeMat,
    tireRubberMat,
    cabGlassMat,
    shelterStoneMat,
    shelterRoofMat,
    cryoAccentMat,
    hotAccentMat,
    healthyMat,
    urgentMat,
    spoiledMat,
    spoiledBeamMat,
    disposables,
  };
}
