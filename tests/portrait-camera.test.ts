// Portrait (src/client/player/portrait.ts): a window taller than it is wide frames you nearer, aims out in front of
// you and widens the lens upward, and one square or wider draws exactly as it always did.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { aimCamera, type Followed } from '../src/client/player/camera';
import { portraitFov } from '../src/client/player/portrait';

const player = (): Followed => ({ view: 'third', pos: new THREE.Vector3(), facing: Math.PI, lookPitch: -.2,
  camYaw: 0, camPitch: .42, camDist: 7.5, stepOffset: 0, wing: 0, rig: null, riding: false,
  colliders: [], street: 0, room: { minX: -50, maxX: 50, minZ: -50, maxZ: 50, wall: 1, enclosed: true } });

const aimed = (aspect: number, p = player()) => {
  const camera = new THREE.PerspectiveCamera(55, aspect);
  aimCamera(camera, p, 0, 0, true);
  return camera;
};
/** Where the camera's line of sight comes down to head height (1.3 m). */
const lookingAt = (camera: THREE.PerspectiveCamera) => {
  const d = camera.getWorldDirection(new THREE.Vector3());
  return camera.position.clone().addScaledVector(d, (1.3 - camera.position.y) / d.y);
};
/** Degrees across, for a vertical `fov` at `aspect`. */
const across = (fov: number, aspect: number) => 2 * Math.atan(Math.tan(fov * Math.PI / 360) * aspect) * 180 / Math.PI;

test('a portrait window frames you nearer and aims out in front of you, without touching your orbit', () => {
  // Facing away from the camera: it looks past you, at whoever you face.
  const p = player();
  const behind = aimed(9 / 16, p);
  assert.ok(behind.position.z < 5, `nearer than the 6.85 m a landscape window has: ${behind.position.z}`);
  assert.ok(lookingAt(behind).z < -.5, 'aimed out past you');
  assert.deepEqual([p.camDist, p.camPitch], [7.5, .42]);
  // Facing the camera (sat on a throne, the line before it): it looks between you and the camera.
  const facing = player();
  facing.facing = 0;
  assert.ok(lookingAt(aimed(9 / 16, facing)).z > .5, 'aimed at what is in front of you, toward the camera');
});

test('square and wider windows draw exactly as before', () => {
  for (const aspect of [1, 1.6, 16 / 9]) {
    const camera = aimed(aspect);
    assert.deepEqual(camera.position.toArray(), [0, 3.5, Math.cos(.42) * 7.5]);
    const before = new THREE.PerspectiveCamera(55, aspect);
    before.position.copy(camera.position);
    before.lookAt(0, 1.3, 0);
    assert.deepEqual(camera.quaternion.toArray(), before.quaternion.toArray());
    assert.equal(portraitFov(55, aspect, true), 55);
    assert.equal(portraitFov(55, aspect, false), 55);
  }
});

test('the portrait framing eases in from square, so dragging a window narrower never makes the camera jump', () => {
  const z = (aspect: number) => aimed(aspect).position.z;
  assert.ok(Math.abs(z(.999) - z(1)) < .01, `${z(.999)} against ${z(1)}`);
  assert.ok(z(.8) < z(.95) && z(.95) < z(1));
  assert.equal(z(.4), z(9 / 16), 'all the way in by 9:16');
  for (const aspect of [.999, .9, .8, .7]) assert.ok(Math.abs(across(portraitFov(55, aspect, false), aspect) - across(portraitFov(55, aspect + .001, false), aspect + .001)) < .1);
});

test('first person keeps your eye height and where you look in a portrait window', () => {
  const p = player();
  p.view = 'first';
  const camera = new THREE.PerspectiveCamera(55, 9 / 16);
  aimCamera(camera, p, .02, -.1, true);
  assert.equal(camera.position.y, 1.4 + .02 - .1);
  assert.equal(camera.rotation.x, p.lookPitch);
});

test('the portrait lens takes in 55 degrees across in first person and 45 in third, and a narrowed one stays as narrow', () => {
  for (const aspect of [405 / 720, 540 / 960, .5]) {
    assert.ok(Math.abs(across(portraitFov(55, aspect, true), aspect) - 55) < 1e-9);
    assert.ok(Math.abs(across(portraitFov(55, aspect, false), aspect) - 45) < 1e-9);
    // At the dart board (30 degrees): as narrow across as it is in a landscape window's height.
    assert.ok(Math.abs(across(portraitFov(30, aspect, true), aspect) - 30) < 1e-9);
  }
  // Barely portrait: the 55 up and down already takes in more than 45 across.
  assert.equal(portraitFov(55, .95, false), 55);
});
