// A dog running about where you can see it keeps the office drawing at the look rate (framerate.ts somethingMoves):
// at the idle rate, with nobody touching the keys or the mouse, it went along in jumps of half a meter.
import * as THREE from 'three';
import type { Ctx } from '../../core/context';
import { somethingMoves } from '../../framerate';
import type { Dog } from './world';

const frustum = new THREE.Frustum();
const seen = new THREE.Matrix4();
const body = new THREE.Sphere(new THREE.Vector3(), 1);

/** Tells the frame pacer when any of `dogs` is on its way and in the camera's view. */
export function keepUpWith(ctx: Ctx, dogs: Iterable<Dog>) {
  let ready = false;
  for (const dog of dogs) {
    if (!dog.going || !dog.root.visible) continue;
    if (!ready) {
      seen.multiplyMatrices(ctx.camera.projectionMatrix, ctx.camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(seen);
      ready = true;
    }
    body.center.copy(dog.root.position);
    if (frustum.intersectsSphere(body)) return somethingMoves(performance.now());
  }
}
