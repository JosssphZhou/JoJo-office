// A visitor walked out by Security, as the page plays it (features/visitor-rules/escort.ts): their
// own page holds them until the office has put them in the lobby, everyone else on the floor sees
// the same walk into the elevator, and the guard goes back to its post.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { inElevator } from '../src/shared/layout.js';
import { ESCORT_MS } from '../src/shared/visitor-rules.js';
import { Escorts, RELEASE_AFTER_MS, type EscortHost, type Standing } from '../src/client/features/visitor-rules/escort.js';
import type { Person } from '../src/client/world/character/index.js';
import type { StairGuard } from '../src/client/features/visitor-rules/world.js';

const ME = 'me';
const OTHER = 'visitor-2';
const POST = { x: 2.55, z: 12.58, rotY: -Math.PI / 2 };

/** A guard with nothing to draw: where it stands, and whether it has hold of someone. */
const fakeGuard = () => {
  const g = { root: new THREE.Object3D(), holding: false, reach() {}, holdOn(on: boolean) { g.holding = on; }, update() {} };
  return g;
};

function office(at: Record<string, Standing>) {
  const log: string[] = [];
  const shown = new Map<string, { at: Standing; moving: boolean }>();
  const posted = fakeGuard();
  let away = false;
  const stair = {
    person: posted as unknown as Person,
    post: POST,
    get away() {
      return away;
    },
    leavePost() {
      away = true;
      log.push('post:left');
    },
    backOnPost() {
      away = false;
      posted.root.position.set(POST.x, 0, POST.z);
      log.push('post:back');
    },
    warn() {},
    atBarrier: () => false,
    setBarrier() {},
  } as unknown as StairGuard;
  posted.root.position.set(POST.x, 0, POST.z);
  const parent = new THREE.Object3D();
  const host: EscortHost = {
    isMe: (id) => id === ME,
    whereIs: (id) => (at[id] ? { ...at[id] } : null),
    // An empty floor: straight there.
    route: (from, to) => [from, to],
    hasElevator: () => true,
    posted: () => stair,
    callOut: () => fakeGuard() as unknown as Person,
    parent: () => parent,
    doors: (open) => log.push(open ? 'doors:open' : 'doors:shut'),
    lock: () => log.push('lock'),
    release: (inLobby) => log.push(inLobby ? 'release:lobby' : 'release:car'),
    show: (id, where, moving) => shown.set(id, { at: { ...where }, moving }),
  };
  return { escorts: new Escorts(host), log, shown, posted, stair };
}

/** Runs the page's frames for `ms`, 60 a second. */
function run(e: Escorts, ms: number, from = 0) {
  const dt = 1 / 60;
  let now = from;
  for (let t = 0; t < ms / 1000; t += dt) {
    now += dt * 1000;
    e.update(dt, t, now);
  }
  return now;
}

test('a visitor walked out holds still for nobody: their page is locked from the start until the office has put them in the lobby', () => {
  const { escorts, log, posted } = office({ [ME]: { x: 0, y: 0, z: 4, rotY: 0 } });
  assert.equal(escorts.locked, false);
  escorts.start(ME, 0);
  assert.ok(escorts.locked, 'locked as soon as Security is sent');
  assert.deepEqual(log, ['post:left', 'lock'], 'the guard leaves the stairs and the page takes the controls');
  // Walked to the car within the time the office gives it.
  run(escorts, ESCORT_MS - 200);
  const mine = escorts.mine();
  assert.ok(mine && inElevator(mine.at.x, mine.at.z), `in the elevator's car by the time the office moves them (at ${mine?.at.x.toFixed(2)}, ${mine?.at.z.toFixed(2)})`);
  assert.ok(mine.aboard);
  assert.ok(escorts.locked, 'still held until the office says');
  // The office puts them on the lobby floor (floor.enter), then says it's over.
  escorts.arrived();
  assert.equal(escorts.locked, false);
  assert.equal(escorts.mine(), null);
  escorts.done(ME);
  assert.deepEqual(log.slice(2), ['release:lobby'], 'let go once, where the arrival put them');
  // The guard walks back to its post and is on watch again.
  run(escorts, 15000, ESCORT_MS);
  assert.ok(log.includes('post:back'));
  assert.equal(posted.holding, false);
});

test('a visitor walked out of the lobby itself (no new floor) is put back in its car when the office says it is over', () => {
  const { escorts, log } = office({ [ME]: { x: 0, y: 0, z: 0, rotY: 0 } });
  escorts.start(ME, 0);
  run(escorts, ESCORT_MS);
  escorts.done(ME);
  assert.equal(escorts.locked, false);
  assert.ok(log.includes('release:car'));
});

test('if the office never says, the page lets the visitor go by itself', () => {
  const { escorts, log } = office({ [ME]: { x: 0, y: 0, z: 0, rotY: 0 } });
  escorts.start(ME, 0);
  run(escorts, RELEASE_AFTER_MS - 100);
  assert.ok(escorts.locked);
  run(escorts, 300, RELEASE_AFTER_MS - 100);
  assert.equal(escorts.locked, false);
  assert.ok(log.includes('release:car'));
});

test('everyone else on the floor sees the same walk: the visitor led into the car, the doors shutting, and nobody else locked', () => {
  const { escorts, log, shown, posted } = office({ [OTHER]: { x: 1, y: 0, z: 6, rotY: 1 } });
  escorts.start(OTHER, 0);
  assert.equal(escorts.locked, false, 'only the visitor is held');
  assert.ok(!log.includes('lock'));
  // The guard reaches them and takes hold, then walks them to the elevator.
  const seen: { x: number; z: number; moving: boolean }[] = [];
  const dt = 1 / 60;
  let held = false;
  for (let t = 0, now = 0; t < ESCORT_MS / 1000; t += dt, now += dt * 1000) {
    escorts.update(dt, t, now);
    const s = shown.get(OTHER);
    if (s) seen.push({ x: s.at.x, z: s.at.z, moving: s.moving });
    held ||= posted.holding;
  }
  assert.ok(held, 'the guard had a hand on their shoulder on the way');
  assert.ok(seen.some((s) => s.moving), 'they were seen walking');
  const last = seen[seen.length - 1];
  assert.ok(inElevator(last.x, last.z), 'and last seen in the car');
  assert.ok(log.includes('doors:shut'));
  // The office takes them away: the guard goes back, the doors open again.
  escorts.done(OTHER);
  run(escorts, 15000, ESCORT_MS);
  assert.ok(log.includes('doors:open'));
  assert.ok(log.includes('post:back'));
});

test('someone on another floor being walked out is not seen here, and a second start for the same visitor does nothing', () => {
  const { escorts, log } = office({});
  escorts.start(OTHER, 0);
  assert.deepEqual(log, []);
  const two = office({ [OTHER]: { x: 1, y: 0, z: 6, rotY: 1 } });
  two.escorts.start(OTHER, 0);
  two.escorts.start(OTHER, 10);
  assert.deepEqual(two.log, ['post:left']);
});

test('a visitor too far from the stairs for the time there is: a guard steps up from nearby, and they still reach the car in time', () => {
  const { escorts, log } = office({ [ME]: { x: -16, y: 0, z: 11, rotY: 0 } });
  escorts.start(ME, 0);
  assert.deepEqual(log, ['lock'], 'the guard at the stairs stays on watch');
  run(escorts, ESCORT_MS - 200);
  const mine = escorts.mine();
  assert.ok(mine && inElevator(mine.at.x, mine.at.z), `in the car in time (at ${mine?.at.x.toFixed(2)}, ${mine?.at.z.toFixed(2)})`);
});
