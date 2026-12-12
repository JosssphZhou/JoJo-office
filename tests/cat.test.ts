import test from 'node:test';
import assert from 'node:assert/strict';
import { CAT_NAME, JUMP_S, catAt, catLegSeconds, type CatState } from '../src/shared/cat.js';
import { WING, builtDesks } from '../src/shared/layout.js';
import { route, walkable, type Pt } from '../src/shared/nav.js';
import { OVERVIEW_AREA } from '../src/shared/pets.js';
import { Cat, perches, type CatEnv } from '../src/server/cat.js';
import type { PeerInfo, WorkerInfo } from '../src/shared/protocol.js';

// 卡皮, the office cat (server/cat.ts, shared/cat.ts): where it can settle, that it can get there, and
// that a leg ending on (or leaving) something high has a jump in it.

const worker = (deskId: string, status: WorkerInfo['status']) => ({ id: `w-${deskId}`, deskId, status }) as WorkerInfo;

test('卡皮 can settle on desks, sills, the couch and the table, and has a clear floor to run up from', () => {
  for (let wing = 0; wing <= WING.rows; wing++) {
    const list = perches([], wing);
    assert.ok(list.some((p) => p.id.startsWith('desk-')), 'a desk');
    assert.ok(list.some((p) => p.id.startsWith('south') || p.id.startsWith('west')), 'a windowsill');
    assert.ok(list.some((p) => p.id.startsWith('couch')), 'the couch');
    assert.ok(list.some((p) => p.id === 'table'), 'the coffee table');
    for (const p of list) {
      assert.ok(walkable(p.approach[0], p.approach[1], wing), `${p.id} (built out ${wing}): the run-up (${p.approach.map((v) => v.toFixed(2))}) is open floor`);
      assert.ok(route([p.approach[0], p.approach[1]], [0, 0], wing).length >= 2, `${p.id} has a way out`);
      assert.ok(p.y > 0.4 && p.y < 1.3, `${p.id} is a jump, not a step or a flight (${p.y})`);
    }
  }
});

test("a desk's perch is beside the laptop, on the worker's side of the desk, at desk height", () => {
  const desk = builtDesks(0).find((d) => !d.beanbag && !d.station)!;
  const ofDesk = (p: { id: string }) => p.id === `${desk.id}+` || p.id === `${desk.id}-`;
  const mine = perches([worker(desk.id, 'working')], 0).filter(ofDesk);
  assert.ok(mine.length >= 1, 'at least one end of the desk is open');
  for (const p of mine) {
    assert.equal(p.y, 0.78);
    assert.equal(p.workerId, `w-${desk.id}`, "it's by that worker's keyboard");
    const [lx, lz] = [p.spot[0] - desk.x, p.spot[1] - desk.z];
    // In the desk's own frame: along its width, and out toward the worker.
    const t = lx * Math.cos(desk.rotY) - lz * Math.sin(desk.rotY);
    const s = lx * Math.sin(desk.rotY) + lz * Math.cos(desk.rotY);
    assert.ok(Math.abs(t) > 0.5 && Math.abs(t) < 0.9, `clear of the laptop, still on the desk (t=${t.toFixed(2)})`);
    assert.ok(s > 0 && s < 0.5, `on the worker's half (s=${s.toFixed(2)})`);
  }
  // Workers at work are the ones it keeps company.
  const weights = (status: WorkerInfo['status']) => perches([worker(desk.id, status)], 0).find(ofDesk)!.weight;
  assert.ok(weights('working') > weights('idle'));
});

const leg = (over: Partial<CatState>): CatState => ({ name: CAT_NAME, path: [[0, 0]], speed: 1, elapsed: 0, act: 'sleep', fromY: 0, toY: 0, ...over });

test('a leg that ends high ends in a jump up, and one that starts high starts with a jump down', () => {
  const up = leg({ path: [[0, 0], [2, 0], [3, 0]], toY: 0.78 });
  assert.equal(catLegSeconds(up), 2 + JUMP_S, 'two seconds of walking, then the jump');
  assert.equal(catAt(up, 1).y, 0, 'on the floor on the way');
  assert.equal(catAt(up, 1).jump, null);
  const mid = catAt(up, 2 + JUMP_S / 2);
  assert.ok(mid.jump?.up && mid.y > 0.3 && mid.x > 2 && mid.x < 3, 'in the air halfway');
  assert.deepEqual([catAt(up, 99).x, catAt(up, 99).y], [3, 0.78], 'lands on top');

  const down = leg({ path: [[3, 0], [2, 0], [0, 0]], fromY: 0.78 });
  assert.equal(catAt(down, 0).y, 0.78);
  assert.ok(catAt(down, JUMP_S / 2).jump && !catAt(down, JUMP_S / 2).jump!.up, 'in the air going down');
  assert.equal(catAt(down, JUMP_S + 0.5).y, 0, 'walking on the floor after');
  assert.equal(catAt(down, 99).y, 0);

  const level = leg({ path: [[0, 0], [1, 0]], fromY: 0.78, toY: 0.78 });
  assert.equal(catAt(level, 0.5).y, 0.78, 'walking along a desk stays on it');
  assert.equal(catAt(level, 0.5).jump, null);
});

function env(workers: WorkerInfo[], sent: CatState[] = []): CatEnv {
  return { workers: () => workers, people: () => [], send: (c) => void sent.push(c) };
}

test('卡皮 starts asleep up on something, and is called 卡皮', () => {
  const cat = new Cat('f', env([worker('desk-1', 'working')]));
  const v = cat.view();
  cat.stop();
  assert.equal(v.name, '卡皮');
  assert.equal(v.act, 'sleep');
  assert.ok(v.toY > 0.4, 'up high');
  assert.equal(v.fromY, v.toY);
});

test('a pat makes it purr where it is, for the one who gave it, and only from within reach', () => {
  const sent: CatState[] = [];
  const cat = new Cat('f', env([], sent));
  const at = cat.view().path[0] as Pt;
  const peer = (x: number, z: number): PeerInfo => ({ id: 'p', name: 'Ada', floor: 'f', x, y: 0, z, rotY: 0 }) as PeerInfo;
  assert.equal(cat.pet(peer(at[0] + 30, at[1])), false, 'too far');
  assert.equal(cat.pet({ ...peer(at[0] + 1, at[1]), floor: 'other' }), false, 'another floor');
  assert.equal(cat.pet(peer(at[0] + 1, at[1])), true);
  const v = cat.view();
  assert.equal(v.act, 'purr');
  assert.equal(v.petBy, 'Ada');
  assert.deepEqual(v.path, [at], "it stays where it is, it doesn't come down");
  assert.equal(v.fromY, v.toY);
  assert.equal(sent.at(-1)?.act, 'purr', 'everyone on the floor is told');
  cat.stop();
});

test("over a long day 卡皮 sleeps most of it, up high, climbs on and off safely, and keeps to the floor it can walk", async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  const legs: CatState[] = [];
  const workers = [worker('desk-3', 'working'), worker('desk-9', 'working'), worker('desk-12', 'idle')];
  const cat = new Cat('f', { ...env(workers), send: (c) => void legs.push(c) });
  const first = cat.view();
  const seen = [first];
  const day = 6 * 3600_000;
  let asleep = 0;
  for (let ms = 0; ms < day; ms += 1000) {
    t.mock.timers.tick(1000);
    const v = cat.view();
    if (v.act === 'sleep' && v.elapsed / 1000 >= catLegSeconds(v)) asleep++;
  }
  cat.stop();
  seen.push(...legs);
  assert.ok(seen.length > 40, `it did things all day (${seen.length} legs)`);
  const kinds = new Set<string>();
  for (const s of seen) {
    for (const [x, z] of s.path) assert.ok(Number.isFinite(x) && Number.isFinite(z), 'a real place');
    assert.ok(s.toY === 0 || (s.toY > 0.4 && s.toY < 1.3), `a sensible height (${s.toY})`);
    if (s.toY > 0 && s.fromY === 0) kinds.add(`up ${s.toY.toFixed(2)}`);
    if (s.fromY > 0 && s.toY === 0) kinds.add('down');
    // Every step along the floor, before the jump up and after the jump down, is on open floor.
    const floorPts = s.toY > s.fromY ? s.path.slice(0, -1) : s.fromY > s.toY ? s.path.slice(1) : s.fromY === 0 ? s.path : [];
    for (const [x, z] of floorPts) assert.ok(walkable(x, z, 0), `(${x.toFixed(2)}, ${z.toFixed(2)}) is open floor`);
    // A jump is a hop, not a leap across the room.
    if (s.toY !== s.fromY) {
      const [a, b] = s.toY > s.fromY ? [s.path.at(-2)!, s.path.at(-1)!] : [s.path[0], s.path[1]];
      assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 1.4, 'a hop');
    }
    // It never goes from one height to another without a jump between them.
    assert.ok(s.fromY === s.toY || s.path.length >= 2, 'a jump has somewhere to go');
  }
  assert.ok([...kinds].filter((k) => k.startsWith('up')).length >= 2, `it climbs onto more than one kind of thing (${[...kinds].join(', ')})`);
  assert.ok(kinds.has('down'), 'and comes down again');
  assert.ok(asleep / (day / 1000) > 0.5, `mostly asleep (${((100 * asleep) / (day / 1000)).toFixed(0)}% of the day)`);
  // Each leg picks up where the one before it ended.
  for (let i = 1; i < seen.length; i++) {
    const a = seen[i - 1];
    const b = seen[i];
    assert.ok(Math.hypot(a.path.at(-1)![0] - b.path[0][0], a.path.at(-1)![1] - b.path[0][1]) < 0.01, `leg ${i} starts where leg ${i - 1} ended`);
    assert.equal(b.fromY, a.toY, `leg ${i} starts at the height leg ${i - 1} ended at`);
  }
});

test('on a floor only the overview watches, 卡皮 stays where its camera can see it', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  const legs: CatState[] = [];
  const cat = new Cat('f', { ...env([worker('desk-3', 'working'), worker('desk-14', 'working')]), send: (c) => void legs.push(c), stay: OVERVIEW_AREA });
  const all = [cat.view()];
  for (let ms = 0; ms < 4 * 3600_000; ms += 1000) t.mock.timers.tick(1000);
  cat.stop();
  all.push(...legs);
  assert.ok(all.length > 20);
  for (const s of all) for (const [x, z] of s.path) assert.ok(x >= OVERVIEW_AREA.minX - 2 && x <= OVERVIEW_AREA.maxX && z >= OVERVIEW_AREA.minZ && z <= OVERVIEW_AREA.maxZ, `(${x.toFixed(1)}, ${z.toFixed(1)}) is in view`);
});
