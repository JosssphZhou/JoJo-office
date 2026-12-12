import * as THREE from 'three';
import type { Collider } from '../world/types';

const ray = new THREE.Ray();
const box = new THREE.Box3();
const hit = new THREE.Vector3();
/** Room for the near plane, including when the view meets a wall at an angle. */
const MARGIN = 0.2;

/** Shortens a camera boom at its first obstruction, including interior walls and ceilings. */
export function clipCamera(target: THREE.Vector3, position: THREE.Vector3, colliders: readonly Collider[]) {
  ray.origin.copy(target);
  ray.direction.copy(position).sub(target);
  const length = ray.direction.length();
  if (length < 1e-6) return;
  ray.direction.divideScalar(length);
  let distance = length;
  for (const c of colliders) {
    box.min.set(c.minX - MARGIN, (c.bottom ?? 0) - MARGIN, c.minZ - MARGIN);
    box.max.set(c.maxX + MARGIN, c.top + MARGIN, c.maxZ + MARGIN);
    // The head can be passing through a hatch or starting inside scenery after a floor change.
    // That solid cannot supply an entry point on the boom; let the camera escape it.
    if (box.containsPoint(target) || !ray.intersectBox(box, hit)) continue;
    distance = Math.min(distance, Math.max(0, hit.distanceTo(target) - 0.01));
  }
  position.copy(target).addScaledVector(ray.direction, distance);
}
