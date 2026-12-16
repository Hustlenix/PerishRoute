import * as THREE from 'three';
import type { RecipientShelter, RescueVehicle, SurplusDrop } from '../engine/types';
import type { SceneMaterialLibrary } from './materials';

export interface NodeUserData {
  nodeKind: 'drop' | 'shelter' | 'vehicle';
  nodeId: string;
}

const hitMat = new THREE.MeshBasicMaterial({ visible: false });

function createHitProxy(radius: number, height: number, userData: NodeUserData): THREE.Mesh {
  const proxy = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, height, 10),
    hitMat
  );
  proxy.position.y = height * 0.5;
  proxy.layers.set(1);
  proxy.userData = userData;
  return proxy;
}

function createCabExtrudeGeometry(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.24, 0);
  shape.lineTo(0.26, 0);
  shape.lineTo(0.28, 0.22);
  shape.lineTo(0.14, 0.44);
  shape.lineTo(-0.24, 0.44);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.44,
    bevelEnabled: true,
    bevelThickness: 0.03,
    bevelSize: 0.025,
    bevelSegments: 2,
  });
  geo.center();
  return geo;
}

const sharedCabGeo = createCabExtrudeGeometry();
const sharedWheelGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.08, 14);
sharedWheelGeo.rotateX(Math.PI / 2);
const sharedRimGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.086, 10);
sharedRimGeo.rotateX(Math.PI / 2);

export function createRescueVehicleGroup(
  vehicle: RescueVehicle,
  mats: SceneMaterialLibrary,
  isSelected: boolean
): { group: THREE.Group; fanRotor: THREE.Object3D | null; wheels: THREE.Object3D[]; localDisposables: Array<{ dispose: () => void }> } {
  const group = new THREE.Group();
  const localDisposables: Array<{ dispose: () => void }> = [];
  const wheels: THREE.Object3D[] = [];
  let fanRotor: THREE.Object3D | null = null;

  // 1. Contact shadow disc
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.85, 20), mats.contactShadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.015;
  group.add(shadow);
  localDisposables.push(shadow.geometry);

  // 2. Chassis frame rail
  const chassisGeo = new THREE.BoxGeometry(1.18, 0.09, 0.46);
  const chassis = new THREE.Mesh(chassisGeo, mats.tireRubberMat);
  chassis.position.set(0, 0.14, 0);
  chassis.castShadow = true;
  group.add(chassis);
  localDisposables.push(chassisGeo);

  // 3. 4 composite wheels (rubber tire + metallic rim)
  const wheelCoords: Array<[number, number]> = [
    [-0.36, -0.24],
    [-0.36, 0.24],
    [0.36, -0.24],
    [0.36, 0.24],
  ];
  for (const [wx, wz] of wheelCoords) {
    const wGroup = new THREE.Group();
    wGroup.position.set(wx, 0.11, wz);
    const tire = new THREE.Mesh(sharedWheelGeo, mats.tireRubberMat);
    const rim = new THREE.Mesh(sharedRimGeo, mats.chromeMat);
    wGroup.add(tire, rim);
    group.add(wGroup);
    wheels.push(wGroup);
  }

  // 4. Aerodynamic cab (beveled extrude + glass windshield)
  const cabBodyMat = new THREE.MeshStandardMaterial({
    color: vehicle.active ? 0xf6f6f1 : 0x9ca09d,
    roughness: 0.34,
    metalness: 0.18,
  });
  localDisposables.push(cabBodyMat);

  const cab = new THREE.Mesh(sharedCabGeo, cabBodyMat);
  cab.position.set(0.35, 0.4, 0);
  cab.castShadow = true;
  cab.receiveShadow = true;
  group.add(cab);

  const windshieldGeo = new THREE.BoxGeometry(0.14, 0.17, 0.42);
  const windshield = new THREE.Mesh(windshieldGeo, mats.cabGlassMat);
  windshield.position.set(0.49, 0.47, 0);
  windshield.rotation.z = -0.35;
  group.add(windshield);
  localDisposables.push(windshieldGeo);

  // 5. Headlights
  const headGeo = new THREE.BoxGeometry(0.03, 0.06, 0.09);
  const headMat = new THREE.MeshStandardMaterial({
    color: 0xfff3c4,
    emissive: 0xfde68a,
    emissiveIntensity: vehicle.active ? 0.85 : 0.1,
    roughness: 0.2,
  });
  localDisposables.push(headGeo, headMat);
  for (const hz of [-0.15, 0.15]) {
    const hl = new THREE.Mesh(headGeo, headMat);
    hl.position.set(0.62, 0.23, hz);
    group.add(hl);
  }

  // 6. Cargo box hull + vehicle color stripe
  const boxMat = new THREE.MeshStandardMaterial({
    color: vehicle.active ? 0xfcfcf8 : 0x8f9490,
    roughness: 0.48,
    metalness: 0.12,
  });
  const stripeMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(vehicle.color),
    roughness: 0.32,
    metalness: 0.22,
  });
  localDisposables.push(boxMat, stripeMat);

  const cargoGeo = new THREE.BoxGeometry(0.76, 0.48, 0.52);
  const cargo = new THREE.Mesh(cargoGeo, boxMat);
  cargo.position.set(-0.22, 0.44, 0);
  cargo.castShadow = true;
  cargo.receiveShadow = true;
  group.add(cargo);
  localDisposables.push(cargoGeo);

  const stripeGeo = new THREE.BoxGeometry(0.77, 0.11, 0.535);
  const stripe = new THREE.Mesh(stripeGeo, stripeMat);
  stripe.position.set(-0.22, 0.44, 0);
  group.add(stripe);
  localDisposables.push(stripeGeo);

  // 7. Thermal equipment on cargo roof (distinct by capability)
  if (vehicle.refrigerated) {
    const unitGeo = new THREE.BoxGeometry(0.28, 0.12, 0.32);
    const unit = new THREE.Mesh(unitGeo, mats.chromeMat);
    unit.position.set(0.0, 0.74, 0);
    unit.castShadow = true;
    group.add(unit);
    localDisposables.push(unitGeo);

    const shroudGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.05, 14);
    const shroud = new THREE.Mesh(shroudGeo, mats.cryoAccentMat);
    shroud.position.set(-0.28, 0.71, 0);
    group.add(shroud);
    localDisposables.push(shroudGeo);

    const bladeGeo = new THREE.BoxGeometry(0.17, 0.015, 0.035);
    const blade1 = new THREE.Mesh(bladeGeo, mats.chromeMat);
    const blade2 = new THREE.Mesh(bladeGeo, mats.chromeMat);
    blade2.rotation.y = Math.PI / 2;
    const rotor = new THREE.Group();
    rotor.position.set(-0.28, 0.745, 0);
    rotor.add(blade1, blade2);
    group.add(rotor);
    fanRotor = rotor;
    localDisposables.push(bladeGeo);
  } else if (vehicle.insulatedHot) {
    const ventGeo = new THREE.CylinderGeometry(0.06, 0.075, 0.12, 12);
    for (const vx of [-0.14, -0.34]) {
      const vent = new THREE.Mesh(ventGeo, mats.hotAccentMat);
      vent.position.set(vx, 0.73, 0);
      group.add(vent);
    }
    localDisposables.push(ventGeo);
  } else {
    const rackGeo = new THREE.BoxGeometry(0.64, 0.04, 0.42);
    const rack = new THREE.Mesh(rackGeo, mats.roofTrimMat);
    rack.position.set(-0.22, 0.7, 0);
    group.add(rack);
    localDisposables.push(rackGeo);
  }

  // Selection ring on ground
  if (isSelected) {
    const ringGeo = new THREE.RingGeometry(0.76, 0.88, 28);
    ringGeo.rotateX(-Math.PI / 2);
    const ring = new THREE.Mesh(ringGeo, stripeMat);
    ring.position.y = 0.03;
    group.add(ring);
    localDisposables.push(ringGeo);
  }

  // 8. Hit proxy
  group.add(createHitProxy(0.75, 0.9, { nodeKind: 'vehicle', nodeId: vehicle.id }));

  return { group, fanRotor, wheels, localDisposables };
}

export function createDonorNodeGroup(
  drop: SurplusDrop,
  status: 'healthy' | 'urgent' | 'spoiled',
  isSelected: boolean,
  mats: SceneMaterialLibrary
): { group: THREE.Group; beaconMesh: THREE.Mesh; localDisposables: Array<{ dispose: () => void }> } {
  const group = new THREE.Group();
  const localDisposables: Array<{ dispose: () => void }> = [];

  const statusMat =
    status === 'spoiled' ? mats.spoiledMat : status === 'urgent' ? mats.urgentMat : mats.healthyMat;

  // 1. Contact shadow
  const shadowGeo = new THREE.CircleGeometry(0.95, 22);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadow = new THREE.Mesh(shadowGeo, mats.contactShadowMat);
  shadow.position.y = 0.015;
  group.add(shadow);
  localDisposables.push(shadowGeo);

  // 2. Concrete loading dock plinth
  const plinthGeo = new THREE.BoxGeometry(1.15, 0.14, 0.95);
  const plinth = new THREE.Mesh(plinthGeo, mats.seawallMat);
  plinth.position.y = 0.07;
  plinth.receiveShadow = true;
  plinth.castShadow = true;
  group.add(plinth);
  localDisposables.push(plinthGeo);

  // 3. Storefront / kitchen structure
  const bodyGeo = new THREE.BoxGeometry(0.86, 0.42, 0.62);
  const body = new THREE.Mesh(bodyGeo, mats.shelterStoneMat);
  body.position.set(-0.06, 0.35, -0.06);
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);
  localDisposables.push(bodyGeo);

  // 4. Dock canopy awning
  const awningGeo = new THREE.BoxGeometry(0.94, 0.06, 0.42);
  const awning = new THREE.Mesh(awningGeo, statusMat);
  awning.position.set(-0.04, 0.56, 0.18);
  awning.rotation.x = 0.16;
  awning.castShadow = true;
  group.add(awning);
  localDisposables.push(awningGeo);

  // 5. Surplus crates stacked on dock
  const crateGeo = new THREE.BoxGeometry(0.18, 0.16, 0.18);
  const crateOffsets: Array<[number, number, number]> = [
    [0.24, 0.22, 0.26],
    [0.03, 0.22, 0.28],
    [0.14, 0.38, 0.27],
  ];
  for (const [cx, cy, cz] of crateOffsets) {
    const crate = new THREE.Mesh(crateGeo, statusMat);
    crate.position.set(cx, cy, cz);
    crate.castShadow = true;
    group.add(crate);
  }
  localDisposables.push(crateGeo);

  // 6. Vertical freshness beacon spire (height reflects batch mass)
  const spireH = Math.max(0.65, Math.min(1.65, 0.45 + drop.massKg / 95));
  const poleGeo = new THREE.CylinderGeometry(0.035, 0.045, spireH, 10);
  const pole = new THREE.Mesh(poleGeo, mats.chromeMat);
  pole.position.set(-0.28, 0.56 + spireH * 0.5, -0.18);
  pole.castShadow = true;
  group.add(pole);
  localDisposables.push(poleGeo);

  const beaconGeo = new THREE.OctahedronGeometry(0.18, 0);
  const beaconMesh = new THREE.Mesh(beaconGeo, statusMat);
  beaconMesh.position.set(-0.28, 0.56 + spireH + 0.18, -0.18);
  beaconMesh.castShadow = true;
  group.add(beaconMesh);
  localDisposables.push(beaconGeo);

  // Ground indicator ring
  const ringGeo = new THREE.RingGeometry(
    isSelected ? 0.76 : 0.66,
    isSelected ? 0.94 : 0.78,
    24
  );
  ringGeo.rotateX(-Math.PI / 2);
  const ring = new THREE.Mesh(ringGeo, statusMat);
  ring.position.y = 0.028;
  group.add(ring);
  localDisposables.push(ringGeo);

  // Tall translucent warning column for spoiled batches (instant visual contrast vs Smart Route)
  if (status === 'spoiled') {
    const beamGeo = new THREE.CylinderGeometry(0.14, 0.56, 3.2, 18, 1, true);
    const beam = new THREE.Mesh(beamGeo, mats.spoiledBeamMat);
    beam.position.y = 1.6;
    group.add(beam);
    localDisposables.push(beamGeo);
  }

  group.add(createHitProxy(0.82, 2.1, { nodeKind: 'drop', nodeId: drop.id }));

  return { group, beaconMesh, localDisposables };
}

export function createShelterNodeGroup(
  shelter: RecipientShelter,
  isSelected: boolean,
  mats: SceneMaterialLibrary
): { group: THREE.Group; localDisposables: Array<{ dispose: () => void }> } {
  const group = new THREE.Group();
  const localDisposables: Array<{ dispose: () => void }> = [];

  // 1. Contact shadow
  const shadowGeo = new THREE.CircleGeometry(1.15, 24);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadow = new THREE.Mesh(shadowGeo, mats.contactShadowMat);
  shadow.position.y = 0.015;
  group.add(shadow);
  localDisposables.push(shadowGeo);

  // 2. Octagonal civic plaza plinth
  const plazaGeo = new THREE.CylinderGeometry(0.92, 1.02, 0.16, 8);
  const plaza = new THREE.Mesh(plazaGeo, mats.seawallMat);
  plaza.position.y = 0.08;
  plaza.receiveShadow = true;
  plaza.castShadow = true;
  group.add(plaza);
  localDisposables.push(plazaGeo);

  // 3. Main civic hall volume
  const hallGeo = new THREE.BoxGeometry(0.98, 0.68, 0.82);
  const hall = new THREE.Mesh(hallGeo, mats.shelterStoneMat);
  hall.position.y = 0.5;
  hall.castShadow = true;
  hall.receiveShadow = true;
  group.add(hall);
  localDisposables.push(hallGeo);

  // 4. Stepped architectural roof + civic spire lantern (tall landmark!)
  const roofGeo = new THREE.ConeGeometry(0.76, 0.42, 4);
  roofGeo.rotateY(Math.PI / 4);
  const roof = new THREE.Mesh(roofGeo, mats.shelterRoofMat);
  roof.position.y = 1.05;
  roof.castShadow = true;
  group.add(roof);
  localDisposables.push(roofGeo);

  const lanternGeo = new THREE.CylinderGeometry(0.14, 0.18, 0.45, 8);
  const lantern = new THREE.Mesh(lanternGeo, mats.shelterStoneMat);
  lantern.position.y = 1.38;
  lantern.castShadow = true;
  group.add(lantern);
  localDisposables.push(lanternGeo);

  const crownGeo = new THREE.ConeGeometry(0.2, 0.34, 8);
  const crown = new THREE.Mesh(crownGeo, mats.healthyMat);
  crown.position.y = 1.75;
  crown.castShadow = true;
  group.add(crown);
  localDisposables.push(crownGeo);

  // 5. Cold-storage cryo tank annex if shelter accepts cold
  if (shelter.acceptsCold) {
    const tankGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.58, 12);
    const tank = new THREE.Mesh(tankGeo, mats.chromeMat);
    tank.position.set(0.62, 0.45, -0.15);
    tank.castShadow = true;
    group.add(tank);
    localDisposables.push(tankGeo);

    const collarGeo = new THREE.CylinderGeometry(0.195, 0.195, 0.1, 12);
    const collar = new THREE.Mesh(collarGeo, mats.cryoAccentMat);
    collar.position.set(0.62, 0.62, -0.15);
    group.add(collar);
    localDisposables.push(collarGeo);
  }

  // 6. Hot meal serving bay if shelter accepts hot
  if (shelter.acceptsHot) {
    const bayGeo = new THREE.BoxGeometry(0.45, 0.28, 0.26);
    const bay = new THREE.Mesh(bayGeo, mats.hotAccentMat);
    bay.position.set(-0.56, 0.3, 0.22);
    bay.castShadow = true;
    group.add(bay);
    localDisposables.push(bayGeo);
  }

  // Selection ring
  const ringGeo = new THREE.RingGeometry(
    isSelected ? 0.96 : 0.88,
    isSelected ? 1.12 : 0.96,
    8
  );
  ringGeo.rotateX(-Math.PI / 2);
  const ring = new THREE.Mesh(ringGeo, isSelected ? mats.healthyMat : mats.shelterRoofMat);
  ring.position.y = 0.025;
  group.add(ring);
  localDisposables.push(ringGeo);

  group.add(createHitProxy(0.95, 2.0, { nodeKind: 'shelter', nodeId: shelter.id }));

  return { group, localDisposables };
}
