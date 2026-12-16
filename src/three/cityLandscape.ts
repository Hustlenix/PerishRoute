import * as THREE from 'three';
import type { RecipientShelter, RescueVehicle, SurplusDrop } from '../engine/types';
import { kmToWorldX, kmToWorldZ } from './coords';
import type { SceneMaterialLibrary } from './materials';

function seededRand(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

export function buildCityLandscape(
  mats: SceneMaterialLibrary,
  drops: SurplusDrop[],
  shelters: RecipientShelter[],
  vehicles: RescueVehicle[]
): { group: THREE.Group; waterMesh: THREE.Mesh; disposables: Array<{ dispose: () => void }> } {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  // 1. Expansive urban basin ground plane (extends into sky fog)
  const groundGeo = new THREE.PlaneGeometry(120, 120);
  groundGeo.rotateX(-Math.PI / 2);
  const ground = new THREE.Mesh(groundGeo, mats.terrainMat);
  ground.position.y = 0;
  ground.receiveShadow = true;
  group.add(ground);
  disposables.push(groundGeo);

  // Waterfront emerald greenbelt park strip along eastern shore
  const parkGeo = new THREE.BoxGeometry(2.1, 0.03, 26);
  const park = new THREE.Mesh(parkGeo, mats.parkMat);
  park.position.set(kmToWorldX(14.0), 0.015, 0);
  park.receiveShadow = true;
  group.add(park);
  disposables.push(parkGeo);

  // 2. Eastern Waterfront Harbor Bay + Quay Wall + Piers + Harbor Boats
  const waterGeo = new THREE.PlaneGeometry(38, 120, 24, 24);
  waterGeo.rotateX(-Math.PI / 2);
  const waterMesh = new THREE.Mesh(waterGeo, mats.waterMat);
  waterMesh.position.set(kmToWorldX(15.2) + 19, 0.045, 0);
  waterMesh.receiveShadow = true;
  group.add(waterMesh);
  disposables.push(waterGeo);

  const quayGeo = new THREE.BoxGeometry(0.5, 0.2, 28);
  const quay = new THREE.Mesh(quayGeo, mats.seawallMat);
  quay.position.set(kmToWorldX(14.8), 0.1, 0);
  quay.receiveShadow = true;
  quay.castShadow = true;
  group.add(quay);
  disposables.push(quayGeo);

  const pierGeo = new THREE.BoxGeometry(1.75, 0.12, 0.44);
  for (const pz of [-5.2, 0.4, 5.6]) {
    const pier = new THREE.Mesh(pierGeo, mats.seawallMat);
    pier.position.set(kmToWorldX(14.8) + 1.0, 0.11, pz);
    pier.castShadow = true;
    pier.receiveShadow = true;
    group.add(pier);
  }
  disposables.push(pierGeo);

  // 3 anchored waterfront supply boats for coastal realism
  const hullGeo = new THREE.BoxGeometry(0.95, 0.16, 0.34);
  const cabinGeo = new THREE.BoxGeometry(0.32, 0.18, 0.24);
  for (const [bx, bz, rot] of [
    [kmToWorldX(16.1), -4.2, 0.22],
    [kmToWorldX(16.4), 1.4, -0.15],
    [kmToWorldX(15.9), 6.4, 0.1],
  ] as const) {
    const boat = new THREE.Group();
    const hull = new THREE.Mesh(hullGeo, mats.shelterStoneMat);
    hull.position.y = 0.08;
    const cabin = new THREE.Mesh(cabinGeo, mats.cryoAccentMat);
    cabin.position.set(-0.15, 0.22, 0);
    boat.add(hull, cabin);
    boat.position.set(bx, 0.04, bz);
    boat.rotation.y = rot;
    group.add(boat);
  }
  disposables.push(hullGeo, cabinGeo);

  // 3. Urban Arterial Roads (Y = 0.025 to avoid Z-fighting)
  const ewRoadGeo = new THREE.BoxGeometry(24, 0.025, 0.78);
  const ewRoad = new THREE.Mesh(ewRoadGeo, mats.roadMat);
  ewRoad.position.set(0, 0.016, kmToWorldZ(6.2));
  ewRoad.receiveShadow = true;
  group.add(ewRoad);
  disposables.push(ewRoadGeo);

  const nsRoadGeo = new THREE.BoxGeometry(0.78, 0.025, 20);
  const nsRoad = new THREE.Mesh(nsRoadGeo, mats.roadMat);
  nsRoad.position.set(kmToWorldX(7.5), 0.017, 0);
  nsRoad.receiveShadow = true;
  group.add(nsRoad);
  disposables.push(nsRoadGeo);

  const southRoadGeo = new THREE.BoxGeometry(22, 0.024, 0.52);
  const southRoad = new THREE.Mesh(southRoadGeo, mats.roadMat);
  southRoad.position.set(-0.5, 0.016, kmToWorldZ(3.1));
  southRoad.receiveShadow = true;
  group.add(southRoad);
  disposables.push(southRoadGeo);

  // Lane dashes (InstancedMesh)
  const dashGeo = new THREE.PlaneGeometry(0.45, 0.065);
  dashGeo.rotateX(-Math.PI / 2);
  const dashes = new THREE.InstancedMesh(dashGeo, mats.roadMarkingMat, 40);
  const dummy = new THREE.Object3D();
  let dIdx = 0;
  for (let i = -10; i <= 10; i += 1.05) {
    if (dIdx >= 40) break;
    dummy.position.set(i, 0.034, kmToWorldZ(6.2));
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    dashes.setMatrixAt(dIdx++, dummy.matrix);
  }
  for (let i = -8.5; i <= 8.5; i += 1.1) {
    if (dIdx >= 40) break;
    dummy.position.set(kmToWorldX(7.5), 0.035, i);
    dummy.rotation.set(0, Math.PI / 2, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    dashes.setMatrixAt(dIdx++, dummy.matrix);
  }
  dashes.count = dIdx;
  dashes.instanceMatrix.needsUpdate = true;
  dashes.computeBoundingSphere();
  group.add(dashes);
  disposables.push(dashGeo);

  const keepOut: Array<{ x: number; z: number; r: number }> = [];
  for (const d of drops) {
    keepOut.push({ x: kmToWorldX(d.coords.x), z: kmToWorldZ(d.coords.y), r: 1.55 });
  }
  for (const s of shelters) {
    keepOut.push({ x: kmToWorldX(s.coords.x), z: kmToWorldZ(s.coords.y), r: 1.75 });
  }
  for (const v of vehicles) {
    keepOut.push({ x: kmToWorldX(v.depotCoords.x), z: kmToWorldZ(v.depotCoords.y), r: 1.3 });
  }

  const isBlocked = (wx: number, wz: number): boolean => {
    if (wx > kmToWorldX(13.6)) return true;
    if (Math.abs(wz - kmToWorldZ(6.2)) < 0.98) return true;
    if (Math.abs(wx - kmToWorldX(7.5)) < 0.98) return true;
    if (Math.abs(wz - kmToWorldZ(3.1)) < 0.85) return true;
    for (const k of keepOut) {
      const dx = wx - k.x;
      const dz = wz - k.z;
      if (dx * dx + dz * dz < k.r * k.r) return true;
    }
    return false;
  };

  // 4. Instanced City Towers & Architectural Blocks (Limestone + Glass Curtain Towers)
  const bldgGeo = new THREE.BoxGeometry(1, 1, 1);
  const maxBuildings = 165;
  const buildings = new THREE.InstancedMesh(bldgGeo, mats.buildingMat, maxBuildings);
  buildings.castShadow = true;
  buildings.receiveShadow = true;

  const glassTowersGeo = new THREE.BoxGeometry(1, 1, 1);
  const maxGlass = 32;
  const glassTowers = new THREE.InstancedMesh(glassTowersGeo, mats.glassTowerMat, maxGlass);
  glassTowers.castShadow = true;
  glassTowers.receiveShadow = true;

  const roofGeo = new THREE.BoxGeometry(0.84, 0.09, 0.84);
  const roofs = new THREE.InstancedMesh(roofGeo, mats.roofTrimMat, maxBuildings + maxGlass);
  roofs.castShadow = true;

  const palette = [
    new THREE.Color('#F2EFE6'),
    new THREE.Color('#E6E4DA'),
    new THREE.Color('#D9D8CF'),
    new THREE.Color('#E8ECE9'),
  ];

  let bCount = 0;
  let gCount = 0;
  let rCount = 0;
  for (let i = 0; i < 460 && bCount < maxBuildings; i++) {
    const gx = (seededRand(i * 3 + 1) - 0.5) * 31 - 1.2;
    const gz = (seededRand(i * 3 + 2) - 0.5) * 24;
    if (isBlocked(gx, gz)) continue;

    const w = 0.65 + seededRand(i * 5 + 3) * 0.82;
    const d = 0.65 + seededRand(i * 5 + 4) * 0.82;
    const distFromCenter = Math.hypot(gx, gz);
    const heightBoost = Math.max(0.42, 1.55 - distFromCenter * 0.06);
    const h = (0.45 + seededRand(i * 5 + 5) * 1.45) * heightBoost;
    const yaw = (Math.floor(seededRand(i * 7) * 4) * Math.PI) / 2;

    if (h > 1.35 && gCount < maxGlass && i % 4 === 0) {
      dummy.position.set(gx, h * 0.5, gz);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(w * 0.9, h * 1.15, d * 0.9);
      dummy.updateMatrix();
      glassTowers.setMatrixAt(gCount++, dummy.matrix);

      dummy.position.set(gx, h * 1.15 + 0.045, gz);
      dummy.scale.set(w * 0.9, 1, d * 0.9);
      dummy.updateMatrix();
      roofs.setMatrixAt(rCount++, dummy.matrix);
    } else {
      dummy.position.set(gx, h * 0.5, gz);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(w, h, d);
      dummy.updateMatrix();
      buildings.setMatrixAt(bCount, dummy.matrix);
      buildings.setColorAt(bCount, palette[bCount % palette.length]);
      bCount++;

      dummy.position.set(gx, h + 0.045, gz);
      dummy.scale.set(w, 1, d);
      dummy.updateMatrix();
      roofs.setMatrixAt(rCount++, dummy.matrix);
    }

    keepOut.push({ x: gx, z: gz, r: Math.max(w, d) * 0.85 });
  }
  buildings.count = bCount;
  glassTowers.count = gCount;
  roofs.count = rCount;
  buildings.instanceMatrix.needsUpdate = true;
  if (buildings.instanceColor) buildings.instanceColor.needsUpdate = true;
  glassTowers.instanceMatrix.needsUpdate = true;
  roofs.instanceMatrix.needsUpdate = true;
  buildings.computeBoundingSphere();
  glassTowers.computeBoundingSphere();
  roofs.computeBoundingSphere();
  group.add(buildings, glassTowers, roofs);
  disposables.push(bldgGeo, glassTowersGeo, roofGeo);

  // 5. Instanced Boulevard & Waterfront Park Trees
  const trunkGeo = new THREE.CylinderGeometry(0.035, 0.055, 0.26, 7);
  const canopyGeo = new THREE.DodecahedronGeometry(0.24, 0);
  const maxTrees = 165;
  const trunks = new THREE.InstancedMesh(trunkGeo, mats.treeTrunkMat, maxTrees);
  const canopies = new THREE.InstancedMesh(canopyGeo, mats.treeCanopyMat, maxTrees);
  trunks.castShadow = true;
  canopies.castShadow = true;

  const foliageColors = [
    new THREE.Color('#2E6B3E'),
    new THREE.Color('#3D804D'),
    new THREE.Color('#245732'),
    new THREE.Color('#53945E'),
  ];

  let tCount = 0;
  for (let i = 0; i < 340 && tCount < maxTrees; i++) {
    let tx: number;
    let tz: number;
    if (i < 54) {
      tx = kmToWorldX(14.15) + (seededRand(i * 11) - 0.5) * 1.1;
      tz = -10.5 + (i / 54) * 21;
    } else {
      tx = (seededRand(i * 13 + 7) - 0.5) * 28;
      tz = (seededRand(i * 13 + 9) - 0.5) * 22;
      if (isBlocked(tx, tz)) continue;
    }

    const scale = 0.85 + seededRand(i * 17) * 0.35;
    dummy.position.set(tx, 0.13 * scale, tz);
    dummy.rotation.set(0, seededRand(i * 19) * Math.PI * 2, 0);
    dummy.scale.setScalar(scale);
    dummy.updateMatrix();
    trunks.setMatrixAt(tCount, dummy.matrix);

    dummy.position.set(tx, 0.36 * scale, tz);
    dummy.scale.set(scale, scale * 1.18, scale);
    dummy.updateMatrix();
    canopies.setMatrixAt(tCount, dummy.matrix);
    canopies.setColorAt(tCount, foliageColors[tCount % foliageColors.length]);
    tCount++;
  }
  trunks.count = tCount;
  canopies.count = tCount;
  trunks.instanceMatrix.needsUpdate = true;
  canopies.instanceMatrix.needsUpdate = true;
  if (canopies.instanceColor) canopies.instanceColor.needsUpdate = true;
  trunks.computeBoundingSphere();
  canopies.computeBoundingSphere();
  group.add(trunks, canopies);
  disposables.push(trunkGeo, canopyGeo);

  return { group, waterMesh, disposables };
}
