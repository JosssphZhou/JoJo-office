// The foot of the stairs up to the boss's office (features/visitor-rules/posts.ts): Security and the
// sign stand there for everyone to see, but only a visitor is stopped, by the barrier. Anyone else walks
// from the room up onto the bottom step past them, and stands at the spot walking-to goes through.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { STAIRS } from '../src/shared/layout.js';
import { blockerAt } from '../src/client/player/collide.js';
import { BARRIER, GUARD_BOX, GUARD_POST, GUARD_SIDE, SIGN_BOX } from '../src/client/features/visitor-rules/posts.js';
import type { Collider } from '../src/client/world/types.js';

const box = (b: { minX: number; maxX: number; minZ: number; maxZ: number }): Collider => ({ ...b, top: 99 });
const body = (colliders: Collider[]) => ({ pos: new THREE.Vector3(), colliders, grounded: true, stepOffset: 0 });
/** Every 5 cm of the way from (x0, z) toward the bottom step, along the stairs' line. */
const way = (x0: number, z: number, to = STAIRS.fromX - 0.02) => Array.from({ length: Math.ceil((to - x0) / 0.05) + 1 }, (_, i) => Math.min(to, x0 + i * 0.05)).map((x) => ({ x, z }));
const blocked = (colliders: Collider[], pts: { x: number; z: number }[]) => pts.filter((p) => blockerAt(body(colliders), p.x, p.z, 0));

test('the guard blocks the centre until stepping aside, then the boss can walk up', () => {
  const centre = (STAIRS.minZ + STAIRS.maxZ) / 2;
  assert.ok(blocked([box(GUARD_BOX)], way(STAIRS.fromX - 2, centre)).length > 0);
  const shift = GUARD_SIDE.z - GUARD_POST.z;
  const posts = [box({ ...GUARD_BOX, minZ: GUARD_BOX.minZ + shift, maxZ: GUARD_BOX.maxZ + shift }), box(SIGN_BOX)];
  // Both approaches start two metres out in the room. Starting just off the bottom step misses a
  // guard that blocks the middle of the approach before the player can reach that step.
  assert.deepEqual(blocked(posts, way(STAIRS.fromX - 2, STAIRS.minZ + 0.45)), []);
  assert.deepEqual(blocked(posts, way(STAIRS.fromX - 2, (STAIRS.minZ + STAIRS.maxZ) / 2)), []);
});

test('a visitor is stopped at the bottom step all the way across it', () => {
  const posts = [box(GUARD_BOX), box(SIGN_BOX), box(BARRIER)];
  for (let z = STAIRS.minZ + 0.33; z < STAIRS.maxZ - 0.33; z += 0.1) assert.ok(blockerAt(body(posts), STAIRS.fromX + 0.1, z, 0), `through at z ${z.toFixed(2)}`);
});
