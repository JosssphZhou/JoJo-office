import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import * as THREE from 'three';
import { barrel, crate } from '../src/client/world/dungeon-props.js';
import { buildDungeon } from '../src/client/world/dungeon.js';
import { kennelPlan } from '../src/client/features/castle/kennel-plan.js';
import { blockerAt, groundAt, stepTo, type Body } from '../src/client/player/collide.js';
import { Sendoffs } from '../src/client/features/workers/sendhome.js';
import type { Guard } from '../src/client/features/workers/sendoff.js';
import type { Collider } from '../src/client/world/types.js';
import { NavGrid, type Pt } from '../src/shared/nav.js';
import { checkCustomMaps, dungeonClear, levelRoute, planOf, prisonSeat, wasting } from '../src/shared/maps/index.js';
import { Jail, MAX_PRISONERS } from '../src/server/jail.js';

function builtDungeon(colliders: Collider[] = []) {
  const mat = new THREE.MeshBasicMaterial();
  return buildDungeon({
    group: new THREE.Group(), still: new THREE.Group(), colliders,
    mats: { stone: mat, stoneDark: mat, iron: mat, wood: mat, woodDark: mat },
    wall: () => mat, flags: () => mat,
  }, planOf('castle').dungeon!);
}

test('the built dungeon routes walkers round its barrels and crate', () => {
  const { nav } = builtDungeon();
  for (const [x, z] of [[-5.25, 21.32], [-4.57, 21.62], [-5.3, 21.92]]) {
    assert.equal(nav.walkable(x, z), false, `furniture at ${x}, ${z} is in the way`);
  }
  const way = nav.route([-6.4, 21.32], [-3.6, 21.32]);
  walkable(way, (x, z) => nav.walkable(x, z), 'round the barrels');
  assert.ok(way.some(([, z]) => Math.abs(z - 21.32) > 0.6), 'takes a detour rather than crossing the barrels');
});

test('dungeon barrels and crates stop a player below ground, but allow walking off their tops', () => {
  const mat = new THREE.MeshBasicMaterial();
  const mats = { iron: mat, wood: mat, woodDark: mat };
  for (const kind of ['barrel', 'crate'] as const) {
    const colliders: Collider[] = [];
    const group = new THREE.Group();
    if (kind === 'barrel') barrel(group, mats, colliders, 0, -4.6, 0, 0);
    else crate(group, mats, colliders, 0, -4.6, 0, 0.42, 0.3);
    const body: Body = { pos: new THREE.Vector3(-1, -4.6, 0), colliders, grounded: true, stepOffset: 0 };
    assert.ok(blockerAt(body, 0, 0, -4.6), `${kind} blocks the dungeon floor`);
    stepTo(body, -0.5, 0);
    assert.ok(body.pos.x < -0.59, `${kind} stops walking into its side`);
    body.pos.set(0, colliders[0].top, 0);
    stepTo(body, 1, 0);
    assert.equal(body.pos.x, 1, `${kind} allows leaving its top`);
  }
});

/** Every step along `way` is walkable: in the hall on `hall`, down in the dungeon (below `ceiling`, by `level`) on `vault`, and on the stairs, on them. */
function walkable(way: Pt[], ok: (x: number, z: number) => boolean, what: string) {
  for (let i = 1; i < way.length; i++) {
    const [x0, z0] = way[i - 1];
    const [x1, z1] = way[i];
    const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.2);
    for (let k = 0; k <= n; k++) {
      const x = x0 + ((x1 - x0) * k) / n;
      const z = z0 + ((z1 - z0) * k) / n;
      assert.ok(ok(x, z), `${what} walks into something at (${x.toFixed(2)}, ${z.toFixed(2)})`);
    }
  }
}

test('the castle has a dungeon, and locks up whoever is sent home in it', () => {
  const plan = planOf('castle');
  const d = plan.dungeon!;
  assert.ok(d, 'a dungeon under the hall');
  assert.ok(plan.sendHome?.keeps, 'workers sent home are kept');
  assert.equal(plan.sendHome!.escort!.name, 'Kingsguard');
  assert.ok(plan.sendHome!.escort!.post.below, 'on watch down in the dungeon');
  assert.ok(d.floor < -4 && d.ceiling < 0, 'under the floor');
  assert.equal(d.steps.at(-1)!.top, d.floor, 'the stairs go all the way down');
  assert.ok(d.steps.every((s, i) => i === 0 || d.steps[i - 1].top - s.top < 0.3), 'a step at a time, none too high to walk');
  assert.ok(d.seats.length >= 40, `room for plenty (${d.seats.length})`);
  // The seats fill round the cells, one each, then round again.
  assert.deepEqual(
    d.seats.slice(0, d.cells.length).map((s) => s.cell),
    d.cells.map((_, i) => i),
  );
});

for (const pack of [false, true]) test(`in the castle a worker can be walked from any seat down the stairs to any cell, and the escort back to its post (dog pack ${pack})`, () => {
  const plan = planOf('castle');
  const d = plan.dungeon!;
  const hall = new NavGrid(plan.bounds, plan.obstacles!);
  const built = builtDungeon();
  const cages = kennelPlan(d, pack);
  built.addFurniture(cages.map((c) => c.collider));
  const vault = built.nav;
  assert.equal(cages.length, pack ? 3 : 1);
  for (const c of cages) assert.equal(vault.walkable(c.x, c.z), false, `${c.who}'s cage blocks walking`);
  assert.equal(vault.walkable(-10.675, 18.425), !pack, 'an absent pack cage leaves its space clear');
  assert.equal(new NavGrid(d.bounds, d.obstacles).walkable(-5.25, 21.32), true, 'adding furniture keeps the shared map plan unchanged');
  const post = plan.sendHome!.escort!.post;
  assert.ok(vault.walkable(post.x, post.z), 'the escort’s post is clear');
  assert.ok(hall.walkable(...d.stairs.top), 'the way onto the stairs is clear');
  assert.ok(vault.walkable(...d.stairs.foot), 'the foot of the stairs is clear');
  // Which grid a point is on: past the top of the stairs, the dungeon's.
  for (const seat of plan.desks) {
    const off = hall.wayFrom(seat, d.stairs.top);
    walkable(off.slice(1), (x, z) => hall.walkable(x, z), `${seat.id} going to the stairs`);
    for (const [i, c] of d.cells.entries()) {
      const down = levelRoute(d, hall, vault, d.stairs.top, false, c.outside, true);
      const at = down.indexOf(d.stairs.start);
      assert.equal(down[at + 1], d.stairs.end, 'down the stairs');
      walkable(down.slice(at + 2), (x, z) => vault.walkable(x, z), `down to cell ${i}`);
      const back = levelRoute(d, hall, vault, c.outside, true, [post.x, post.z], true);
      walkable(back, (x, z) => vault.walkable(x, z), `from cell ${i} back to the post`);
    }
  }
  // And back up, out of the dungeon, to the hall.
  const up = levelRoute(d, hall, vault, [post.x, post.z], true, [0, 0], false);
  assert.ok(up.some((p) => p === d.stairs.end) && up.some((p) => p === d.stairs.start), 'up the stairs');
  assert.deepEqual(up.at(-1), [0, 0]);
});

test('a prisoner stays in the seat it was thrown into, and once every seat has been taken the oldest are bones on the heap', () => {
  const d = planOf('castle').dungeon!;
  const n = d.seats.length;
  assert.equal(prisonSeat(d, 0, 1), d.seats[0]);
  assert.equal(prisonSeat(d, 5, 20), d.seats[5]);
  // One more than there are seats: the first goes to the heap, and the newest takes its seat.
  assert.equal(prisonSeat(d, 0, n + 1), null);
  assert.equal(prisonSeat(d, n, n + 1), d.seats[0]);
  assert.equal(prisonSeat(d, 1, n + 1), d.seats[1], 'nobody else moves');
});

test('locked up, a worker wastes away: thinner till it starves to death, then it rots to the bone', () => {
  const p = { starveMs: 24 * 3_600_000, rotMs: 12 * 3_600_000 };
  const at = 1_000_000;
  const h = (n: number) => at + n * 3_600_000;
  assert.deepEqual(wasting(at, at, p), { thin: 0, dead: false, rot: 0 });
  assert.deepEqual(wasting(at, h(12), p), { thin: 0.5, dead: false, rot: 0 });
  assert.deepEqual(wasting(at, h(24), p), { thin: 1, dead: true, rot: 0 });
  assert.deepEqual(wasting(at, h(30), p), { thin: 1, dead: true, rot: 0.5 });
  assert.deepEqual(wasting(at, h(100), p), { thin: 1, dead: true, rot: 1 });
  // A clock a little behind doesn't bring anyone back.
  assert.deepEqual(wasting(at, at - 5000, p), { thin: 0, dead: false, rot: 0 });
});

test('a map of your own can script sending workers home its own way, and says what is wrong with a script that can’t work', () => {
  const [kind, noEscort, noDungeon, after, place, ok, doorOnly] = checkCustomMaps([
    { file: 'kind.json', json: { id: 'kind', name: 'Kind', extends: 'castle', sendHome: { steps: [{ do: 'dance' }] } } },
    { file: 'no-escort.json', json: { id: 'no-escort', name: 'No escort', extends: 'castle', sendHome: { escort: null, steps: [{ do: 'fetch' }, { do: 'walk', to: 'door' }] } } },
    { file: 'no-dungeon.json', json: { id: 'no-dungeon', name: 'No dungeon', extends: 'castle', dungeon: null } },
    { file: 'after.json', json: { id: 'after', name: 'After', extends: 'castle', sendHome: { steps: [{ do: 'jail' }, { do: 'say', text: 'hi' }] } } },
    { file: 'place.json', json: { id: 'place', name: 'Place', extends: 'castle', sendHome: { steps: [{ do: 'walk', to: 'moon' }] } } },
    {
      file: 'ok.json',
      json: {
        id: 'ok',
        name: 'Quick',
        extends: 'castle',
        sendHome: { steps: [{ do: 'pack' }, { do: 'walk', to: 'dungeon', run: true }, { do: 'say', text: ['bye', 'oh no'] }, { do: 'jail' }], starveHours: 0.5, rotHours: 0.25 },
      },
    },
    { file: 'door.json', json: { id: 'door', name: 'Out', extends: 'castle', dungeon: null, sendHome: { escort: null, steps: [{ do: 'pack' }, { do: 'walk', to: 'door' }] } } },
  ]);
  assert.match(kind.error!, /"dance", which isn't a step there is/);
  assert.match(noEscort.error!, /an escort fetching the worker, and no escort/);
  assert.match(noDungeon.error!, /and the map has no dungeon/);
  assert.match(after.error!, /locked up by then, so only its escort/);
  assert.match(place.error!, /should be one of "door", "stairs"/);
  assert.equal(ok.error, undefined);
  const quick = planOf('ok', [ok]).sendHome!;
  assert.ok(quick.keeps);
  assert.equal(quick.starveMs, 30 * 60_000);
  assert.equal(quick.rotMs, 15 * 60_000);
  assert.equal(doorOnly.error, undefined);
  const out = planOf('door', [doorOnly]);
  assert.equal(out.dungeon, undefined);
  assert.equal(out.sendHome!.keeps, false, 'walked out, not kept');
  // Without a sendHome at all a worker walks out, the way it always has.
  const [plain] = checkCustomMaps([{ file: 'plain.json', json: { id: 'plain', name: 'Plain', extends: 'castle', dungeon: null, sendHome: null } }]);
  assert.equal(plain.error, undefined);
  assert.equal(planOf('plain', [plain]).sendHome, undefined);
});

test('a dungeon has to fit: under the hall, its stairs clear of the tables, its cells clear of each other', () => {
  const cells = (extra: unknown[]) => ({ cells: [{ x: -9.1, z: 17.6, rotY: 0, width: 4.6, depth: 4 }, ...extra] });
  const [outside, table, overlap, steep, ok] = checkCustomMaps([
    { file: 'outside.json', json: { id: 'outside', name: 'x', extends: 'castle', dungeon: { x: 10 } } },
    { file: 'table.json', json: { id: 'table', name: 'x', extends: 'castle', props: [{ kind: 'table', x: 8.3, z: 16, width: 1.4, length: 3 }] } },
    { file: 'overlap.json', json: { id: 'overlap', name: 'x', extends: 'castle', dungeon: cells([{ x: -8, z: 17.6, rotY: 0, width: 4.6, depth: 4 }]) } },
    { file: 'steep.json', json: { id: 'steep', name: 'x', extends: 'castle', dungeon: { stairs: { rotY: 0.3 } } } },
    { file: 'ok.json', json: { id: 'mine', name: 'x', extends: 'castle', dungeon: cells([]) } },
  ]);
  assert.match(outside.error!, /dungeon should be under the hall/);
  assert.match(table.error!, /stairs come up through something in the hall/);
  assert.match(overlap.error!, /runs into dungeon\.cells\[0\]/);
  assert.match(steep.error!, /should be a quarter turn/);
  assert.equal(ok.error, undefined);
  const d = planOf('mine', [ok]).dungeon!;
  assert.equal(d.cells.length, 1);
  assert.equal(d.seats.length, d.cells[0].spots.length);
  for (const s of d.cells[0].spots) assert.ok(s.x > -11.4 && s.x < -6.8 && s.z > 13.6 && s.z < 17.6, 'every seat inside the cell');
  assert.ok(!dungeonClear(d, -9.1, 15.6), 'inside a cell isn’t somewhere to walk');
  assert.ok(dungeonClear(d, -9.1, 19), 'in front of it is');
});

test('the jail remembers everyone locked up, keeps the latest by name, and survives a restart', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'jail-'));
  let now = 1000;
  const jail = new Jail(dir, () => now);
  assert.deepEqual(jail.state(), { prisoners: [], bones: 0 });
  jail.add({ id: 'w1', name: 'Pixel', color: '#ef476f', workedMs: 60_000 });
  now = 2000;
  const s = jail.add({ id: 'w2', name: 'Byte', color: '#06d6a0' });
  assert.deepEqual(s.prisoners, [
    { id: 'w1', name: 'Pixel', color: '#ef476f', at: 1000, workedMs: 60_000 },
    { id: 'w2', name: 'Byte', color: '#06d6a0', at: 2000 },
  ]);
  // Back after a restart, just as it was.
  assert.deepEqual(new Jail(dir).state(), s);
  // Past the most kept by name, the oldest are only counted: bones on the heap.
  for (let i = 0; i < MAX_PRISONERS; i++) jail.add({ id: `x${i}`, name: `X${i}`, color: '#000000' });
  const full = jail.state();
  assert.equal(full.prisoners.length, MAX_PRISONERS);
  assert.equal(full.bones, 2);
  assert.equal(full.prisoners[0].id, 'x0');
  // A broken file is an empty dungeon, not a broken office.
  const bad = mkdtempSync(path.join(tmpdir(), 'jail-'));
  const j2 = new Jail(bad);
  j2.add({ id: 'a', name: 'A', color: '#111111' });
  assert.ok(readFileSync(path.join(bad, 'jail.json'), 'utf8').includes('"A"'));
});

for (const fps of [60, 15, 10]) test(`the escort fetching a worker runs up the dungeon stairs onto the hall's floor, not along under it (${fps} fps)`, () => {
  const plan = planOf('castle');
  const d = plan.dungeon!;
  const hall = new NavGrid(plan.bounds, plan.obstacles!);
  const colliders: Collider[] = [];
  const built = builtDungeon(colliders);
  // The hall's floor, round the hole the stairs go down through.
  const [o0, o1, p0, p1] = d.opening;
  const { minX, maxX, minZ, maxZ } = plan.bounds;
  for (const [a, b, c, e] of [[minX, o0, minZ, maxZ], [o1, maxX, minZ, maxZ], [o0, o1, minZ, p0], [o0, o1, p1, maxZ]]) colliders.push({ minX: a, maxX: b, minZ: c, maxZ: e, top: 0, bottom: -0.4 });
  const ground = (x: number, z: number, y: number) => Math.max(groundAt(colliders, x, z, y), d.floor);
  const spot = plan.sendHome!.escort!.post;
  const post = { ...spot, y: d.floor - 0.07 };
  const person = () => ({ root: new THREE.Object3D(), holdOn() {}, update() {}, say() {} });
  const world = { plan, nav: hall, dungeon: { plan: d, nav: built.nav }, escort: { post, guard: person(), make: person }, group: new THREE.Group() };
  const quiet = { step() {}, door() {}, thud() {}, airlock() {} };
  const sendoffs = new Sendoffs(new THREE.Group(), ground, quiet, () => {}, () => world as never, {} as never, {} as never);
  sendoffs.update(0, 0);
  const g = (sendoffs as unknown as { guards: Guard[] }).guards[0];
  // Up from its post to the round table, at a run.
  const to: Pt = [6.6, -16.5];
  g.way = levelRoute(d, hall, built.nav, [post.x, post.z], true, to, false);
  g.next = 1;
  g.speed = 4.8;
  g.mode = 'go';
  const up = g.way.indexOf(d.stairs.start);
  const out = (x: number, z: number) => x < o0 - 0.5 || x > o1 + 0.5 || z < p0 - 0.5 || z > p1 + 0.5;
  for (let i = 0; i < 30 * fps && g.mode === 'go'; i++) {
    sendoffs.update(1 / fps, i / fps);
    const { x, y, z } = g.root.position;
    if (g.next > up && out(x, z)) assert.ok(y > -0.3, `in the hall at ${x.toFixed(2)}, ${z.toFixed(2)} its feet are at ${y.toFixed(2)}, under the floor`);
  }
  assert.equal(g.mode, 'wait', 'it got there');
  assert.ok(Math.abs(g.root.position.y + 0.07) < 0.05, `on the hall's floor at the table (${g.root.position.y.toFixed(2)})`);
});
