import test from 'node:test';
import assert from 'node:assert/strict';

import * as THREE from 'three';

import { LOFT, MEETING_ROOM, MEETING_TABLE, STAIRS, SEATING_BY_ID } from '../src/shared/layout.js';
import { MAILBOX } from '../src/shared/mailbox.js';
import { PERCH, WAIT_SPOT, WAIT_LETTER, officePlaces } from '../src/client/features/owl/world.js';
import { walkable } from '../src/shared/nav.js';
import { setLanguage, tr } from '../src/client/i18n/index.js';
import { bossDesk } from '../src/client/features/bossoffice/world.js';
import { loft } from '../src/client/world/office/loft.js';
import type { Site } from '../src/client/world/office/fixture.js';
import type { Collider, Interactable } from '../src/client/world/types.js';

// The boss's office is the loft upstairs (world/office/loft.ts). The little office that stood on floor one was
// taken down, and the loft's computer plays Balatro (tests/boss-computer.test.ts).

test('in Chinese the loft is the boss office, not the supervisor office', () => {
  setLanguage('zh-CN');
  assert.equal(tr('👑 Boss Office'), '老板办公室');
  assert.equal(tr('👑 BOSS'), '老板');
  assert.equal(tr("🪑 Boss's chair"), '老板椅');
  assert.equal(tr("boss's chair"), '老板椅上');
  assert.equal(tr("👔 in the boss's office"), '在老板办公室');
});

test("nothing stands on floor one where the boss's office was", () => {
  for (let x = -5.8; x <= -1; x += 0.2) for (let z = 6.9; z <= 9.7; z += 0.2) assert.ok(walkable(x, z, 0), `(${x.toFixed(1)}, ${z.toFixed(1)}) is open floor`);
});

/** A canvas that draws nothing, since the test runner has no browser. */
function withCanvas<T>(body: () => T): T {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const context = new Proxy({ createLinearGradient: () => ({ addColorStop() {} }), createRadialGradient: () => ({ addColorStop() {} }), measureText: () => ({ width: 10 }) }, { get: (target, key) => Reflect.get(target, key) ?? (() => {}) });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: () => ({ width: 0, height: 0, getContext: () => context }) } });
  try {
    return body();
  } finally {
    if (original) Object.defineProperty(globalThis, 'document', original);
    else Reflect.deleteProperty(globalThis, 'document');
  }
}

test("the loft's desk has a computer: its monitor and desk are what you aim at, and it stands in the loft", () => {
  withCanvas(() => {
    const group = new THREE.Group();
    const colliders: Collider[] = [];
    const interactables: Interactable[] = [];
    const handles: Record<string, unknown> = {};
    const looks = { wall: new THREE.MeshBasicMaterial(), trim: new THREE.MeshBasicMaterial(), planks: [] } as never;
    const walls: unknown[][] = [];
    const site = { group, colliders, interactables, looks, wall: (...a: unknown[]) => walls.push(a), get: (k: string) => handles[k] } as unknown as Site;
    Object.assign(handles, loft(site).handle);
    const built = bossDesk(site).handle!.bossDesk;
    const computers = interactables.filter((it) => it.kind === 'bossoffice');
    assert.deepEqual(computers, [built.interactable]);
    const { x, z, y } = built.interactable;
    assert.ok(x > LOFT.minX && x < LOFT.maxX && z > LOFT.minZ && z < LOFT.maxZ, 'in the loft');
    assert.equal(y, LOFT.y);
    // The chair is still its own seat, and clicking the monitor is the computer, not the chair.
    assert.equal(interactables.filter((it) => it.kind === 'seat' && it.seatId === 'boss-chair').length, 1);
    assert.equal(built.screen.userData.interact, built.interactable);
    assert.equal(built.screen.parent!.userData.interact, built.interactable);
    // The jester card's wall space is taken, so no picture is hung over it.
    assert.equal(walls.length, 1);
  });
});

// The meeting room now follows the expanded loft; the staircase keeps its position.
test('the larger loft has at least twice the original 45 square metres and more headroom', () => {
  assert.ok((LOFT.maxX - LOFT.minX) * (LOFT.maxZ - LOFT.minZ) >= 90);
  assert.ok(LOFT.height >= 3.5);
  assert.deepEqual(STAIRS, { fromX: 3, toX: 9, minZ: 11.2, maxZ: 13, steps: 15 });
  assert.deepEqual(MEETING_ROOM, { minX: 9, maxX: 18, minZ: 2, maxZ: 13, height: 2.75, door: { x0: 10, x1: 11.4 } });
  assert.deepEqual(MEETING_TABLE, { x: 13.7, z: 10.5, width: 4.2, depth: 1.7, height: 0.76 });
});

test('the rendered desk faces the stair entrance and its chair and computer move with it', () => {
  withCanvas(() => {
    const group = new THREE.Group(), colliders: Collider[] = [], interactables: Interactable[] = [];
    const handles: Record<string, unknown> = {};
    const site = { group, colliders, interactables, looks: { wall: new THREE.MeshBasicMaterial(), trim: new THREE.MeshBasicMaterial(), planks: [] }, wall() {}, get: (k: string) => handles[k] } as unknown as Site;
    Object.assign(handles, loft(site).handle);
    const computer = bossDesk(site).handle!.bossDesk;
    group.updateMatrixWorld(true);
    const desk = computer.screen.parent!;
    const front = new THREE.Vector3(0, 0, -1).transformDirection(desk.matrixWorld);
    const entrance = new THREE.Vector3(STAIRS.toX, LOFT.y, (STAIRS.minZ + STAIRS.maxZ) / 2);
    const toEntrance = entrance.sub(desk.getWorldPosition(new THREE.Vector3())).setY(0).normalize();
    assert.ok(front.dot(toEntrance) > 0.999, 'the front of the desk points straight at the entrance');
    let chair: THREE.Object3D | undefined;
    group.traverse(o => { if (o.userData.interact?.seatId === 'boss-chair') chair = o; });
    assert.ok(chair);
    const at = chair.getWorldPosition(new THREE.Vector3());
    const seat = SEATING_BY_ID.get('boss-chair')!;
    assert.ok(Math.hypot(at.x - seat.x, at.z - seat.z) < 0.001, 'seat and rendered chair agree');
    for (const it of [computer.interactable, ...interactables.filter(it => it.kind === 'seat' && ['boss-chair', 'loft-couch', 'boss-guest-1', 'boss-guest-2'].includes(it.seatId!))]) {
      assert.ok(it.x > LOFT.minX && it.x < LOFT.maxX && it.z > LOFT.minZ && it.z < LOFT.maxZ, `${it.seatId ?? it.kind} is indoors`);
      assert.equal(it.y, LOFT.y);
    }
    assert.ok(Math.hypot(seat.x - computer.interactable.x, seat.z - computer.interactable.z) < 2.2, 'J remains in reach from the chair');
    assert.equal(interactables.filter(it => it.seatId?.startsWith('boss-guest-')).length, 2);
  });
});

test('overview hides the complete loft fixture while keeping downstairs geometry untouched', () => {
  const old = Object.getOwnPropertyDescriptor(globalThis, 'location');
  Object.defineProperty(globalThis, 'location', { configurable: true, value: { search: '?overview' } });
  try {
    withCanvas(() => {
      const group = new THREE.Group(), below = new THREE.Group();
      group.add(below);
      const site = { group, colliders: [], interactables: [], looks: { wall: new THREE.MeshBasicMaterial(), trim: new THREE.MeshBasicMaterial(), planks: [] } } as unknown as Site;
      loft(site);
      assert.equal(group.getObjectByName('boss-office-loft')?.visible, false);
      assert.equal(below.visible, true);
    });
  } finally {
    if (old) Object.defineProperty(globalThis, 'location', old);
    else Reflect.deleteProperty(globalThis, 'location');
  }
});

test('owl home and desk landings remain indoors and its doorway remains the stair entrance', () => {
  for (const [x, z] of [[PERCH.x, PERCH.z], [WAIT_SPOT.at.x, WAIT_SPOT.at.z], [WAIT_LETTER.at.x, WAIT_LETTER.at.z]]) {
    assert.ok(x > LOFT.minX && x < LOFT.maxX && z > LOFT.minZ && z < LOFT.maxZ);
  }
  const places = officePlaces(WAIT_SPOT, () => new Map());
  const door = places.loftDoor.find(at => Math.abs(at.x - STAIRS.toX) < 0.3)!;
  assert.ok(door && door.z >= STAIRS.minZ && door.z <= STAIRS.maxZ);
  assert.equal(places.mailbox.at.y, MAILBOX.height);
});
