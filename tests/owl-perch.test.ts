import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { perchStand } from '../src/client/features/owl/world.js';
import { BOSS_PERCH } from '../src/shared/boss-loft.js';
import { LOFT } from '../src/shared/layout.js';
import { EYE_HEIGHT } from '../src/client/player/camera.js';

// With no main conversation the perch stands empty, and E by it says so (docs/信鸮.md): the aim has to land
// on the perch where the owl would sit, or the hint bar stays blank and E does nothing (审查 1, 不挡路第 5 条).

test('with no owl on it, looking at the perch from two metres in front still lands on the perch', () => {
  const stand = perchStand();
  stand.updateMatrixWorld(true);
  // Where the verify office's 信鸮 stand puts you: 2.2 m west of the perch, eyes level, looking a touch down at it.
  const from = new THREE.Vector3(BOSS_PERCH.x - 2.2, LOFT.y + EYE_HEIGHT, BOSS_PERCH.z);
  const ray = new THREE.Raycaster(from, new THREE.Vector3(Math.cos(0.05), -Math.sin(0.05), 0));
  assert.ok(ray.intersectObject(stand, true).length > 0);
});
