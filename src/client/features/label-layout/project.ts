import * as THREE from 'three';
import type { Box } from './layout';

const position = new THREE.Vector3();
const scale = new THREE.Vector3();
const projected = new THREE.Vector3();

/** Where a world point lands on the screen (CSS pixels), how far it is from the camera, and how many pixels a metre is there. */
export function screenPoint(world: THREE.Vector3, camera: THREE.PerspectiveCamera, width: number, height: number) {
  position.copy(world).applyMatrix4(camera.matrixWorldInverse);
  const depth = -position.z;
  if (depth <= 0.01) return undefined;
  projected.copy(world).project(camera);
  return { x: (projected.x + 1) * width / 2, y: (1 - projected.y) * height / 2, depth, perMetre: camera.projectionMatrix.elements[5] / depth * height / 2 };
}

/** The rectangle a sprite fills on the screen, honouring its `center`. */
export function spriteBox(sprite: THREE.Sprite, camera: THREE.PerspectiveCamera, width: number, height: number): (Box & { x: number; y: number; depth: number }) | undefined {
  sprite.getWorldPosition(scale);
  const at = screenPoint(scale, camera, width, height);
  if (!at) return undefined;
  sprite.getWorldScale(scale);
  const w = scale.x * camera.projectionMatrix.elements[0] / at.depth * width / 2;
  const h = scale.y * camera.projectionMatrix.elements[5] / at.depth * height / 2;
  if (!w || !h) return undefined;
  return { left: at.x - w * sprite.center.x, top: at.y - h * (1 - sprite.center.y), width: w, height: h, x: at.x, y: at.y, depth: at.depth };
}
