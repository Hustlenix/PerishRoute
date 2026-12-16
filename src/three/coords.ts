import * as THREE from 'three';

export const WORLD_SCALE = 1.4;
export const KM_CENTER_X = 8;
export const KM_CENTER_Y = 5.5;

export function kmToWorldX(kmX: number): number {
  return (kmX - KM_CENTER_X) * WORLD_SCALE;
}

export function kmToWorldZ(kmY: number): number {
  return -(kmY - KM_CENTER_Y) * WORLD_SCALE;
}

export function kmToWorldVec3(kmX: number, kmY: number, y = 0, out = new THREE.Vector3()): THREE.Vector3 {
  return out.set(kmToWorldX(kmX), y, kmToWorldZ(kmY));
}
