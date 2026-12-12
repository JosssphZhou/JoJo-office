import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { placeAmbient } from '../src/client/features/ambient-labels/layout.js';

const W = 1280, H = 720;
const camera = new THREE.PerspectiveCamera(60, W / H, 0.1, 100);
camera.updateMatrixWorld(); camera.updateProjectionMatrix();
const label = (x: number, y: number, z: number) => {
  const s = new THREE.Sprite();
  s.name = 'worker-name'; s.userData.text = '御林铁卫';
  s.center.set(0.5, 0); s.scale.set(1.2, 0.3, 1); s.position.set(x, y, z);
  return s;
};

test('a scene character whose name anchor leaves the screen has its name hidden, not pinned to the edge', () => {
  const scene = new THREE.Scene();
  const seen = label(0, 0, -6), below = label(0, -9, -6);
  scene.add(seen, below); scene.updateMatrixWorld(true);
  placeAmbient(scene, camera, W, H, [], { left: 8, top: 8, width: W - 16, height: H - 16 }, new Set());
  assert.equal(seen.visible, true);
  assert.equal(below.visible, false);
});

test('a bubble put away by its owner while it was off screen stays away when it comes back into view', () => {
  // The guard's 「老板请进」: shown for the bow, off screen behind the boss on the stairs when its time is up,
  // and never touched again once the guard is back on post (see visitor-rules/greeting.ts).
  const scene = new THREE.Scene();
  const bubble = label(0, -9, -6);
  bubble.name = 'guard-greeting-bubble';
  scene.add(bubble); scene.updateMatrixWorld(true);
  const view = { left: 8, top: 8, width: W - 16, height: H - 16 };
  placeAmbient(scene, camera, W, H, [], view, new Set());
  bubble.visible = false;
  bubble.position.set(0, 0, -6); scene.updateMatrixWorld(true);
  for (let frame = 0; frame < 3; frame++) placeAmbient(scene, camera, W, H, [], view, new Set());
  assert.equal(bubble.visible, false);
});
