import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { DORAEMON_AREA, WALK_SPEED, doraemonAt, doraemonDay, floorSeed } from '../src/shared/doraemon.js';
import { AISLES } from '../src/shared/flow.js';
import { DORAEMON_TIMELAPSE, NO_FEATURES, type OfficeFeatures } from '../src/shared/features.js';
import { LOFT, MEETING_ROOM, SEATING, SEATS, STAIRS, WALL_HEIGHT } from '../src/shared/layout.js';
import { TABLE_CAPACITY, TABLE_SEATS, inTableWay, layoutFor } from '../src/shared/long-table.js';
import { officeNav } from '../src/shared/nav.js';
import { latestTimelapse, localDate } from '../src/server/doraemon/timelapse.js';
import { timeMachineState } from '../src/client/features/doraemon/pocket.js';
import { gather, KEEP, steer, YOU_KEEP, youKeep } from '../src/client/features/doraemon/crowd.js';
import { Greeter } from '../src/client/features/doraemon/react.js';
import { loadConfig } from '../src/server/config.js';
import { startServer } from '../src/server/server.js';
import chinese from '../src/client/i18n/locales/zh-CN.json';
import english from '../src/client/i18n/locales/en.json';

const DAY = 86_400_000;

async function startOffice(t: test.TestContext, features: OfficeFeatures) {
  const home = mkdtempSync(path.join(os.tmpdir(), 'office-doraemon-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const publicDir = path.join(home, 'public');
  mkdirSync(publicDir);
  writeFileSync(path.join(publicDir, 'index.html'), '<!doctype html><html><head><title>office</title></head><body></body></html>');
  const port = await new Promise<number>((resolve) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const p = (s.address() as net.AddressInfo).port;
      s.close(() => resolve(p));
    });
  });
  const cfg = loadConfig(['--home', home, '--password', 'fixture', '--port', String(port)]);
  cfg.source = 'herdr';
  const office = await startServer(cfg, { publicDir, features, herdr: { pollMs: 100_000, eventsFile: path.join(home, 'events.jsonl'), run: async () => '' } });
  t.after(() => office.shutdown());
  return `http://127.0.0.1:${port}`;
}

/** A folder of timelapses for the server to find, with AGENT_OFFICE_TIMELAPSE_DIR pointing at it for this test. */
function filmFolder(t: test.TestContext): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'office-timelapse-'));
  const before = process.env.AGENT_OFFICE_TIMELAPSE_DIR;
  process.env.AGENT_OFFICE_TIMELAPSE_DIR = dir;
  t.after(() => {
    if (before === undefined) delete process.env.AGENT_OFFICE_TIMELAPSE_DIR;
    else process.env.AGENT_OFFICE_TIMELAPSE_DIR = before;
    rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

/** A film written a minute ago, so it counts as finished. */
function film(dir: string, name: string, bytes = 'not really a film') {
  const file = path.join(dir, name);
  writeFileSync(file, bytes);
  const then = new Date(Date.now() - 60_000);
  utimesSync(file, then, then);
  return file;
}

test('off, the office has no 哆啦A梦: the time machine is not a route and the page loads nothing of him', async (t) => {
  const off = await startOffice(t, NO_FEATURES);
  assert.equal((await fetch(`${off}${DORAEMON_TIMELAPSE.latest}`)).status, 404);
  assert.equal((await fetch(`${off}${DORAEMON_TIMELAPSE.video}2026-10-03.mp4`)).status, 404);
});

test('with no timelapse today the time machine says so instead of failing, and offers an older one', async (t) => {
  const dir = filmFolder(t);
  const on = await startOffice(t, { ...NO_FEATURES, doraemon: true });
  const ask = async () => (await (await fetch(`${on}${DORAEMON_TIMELAPSE.latest}`)).json()) as Record<string, unknown>;

  const none = await ask();
  assert.equal(none.none, true);
  assert.deepEqual(timeMachineState(none), { kind: 'notToday' });

  const yesterday = localDate(Date.now() - DAY);
  film(dir, `${yesterday}.mp4`);
  const old = await ask();
  assert.equal(old.isToday, false);
  assert.equal(old.date, yesterday);
  const state = timeMachineState(old);
  assert.equal(state.kind, 'notToday');
  assert.equal(state.kind === 'notToday' && state.older?.date, yesterday);

  const today = localDate();
  film(dir, `${today}.mp4`);
  film(dir, `${today}-2.mp4`, '0123456789');
  const fresh = await ask();
  assert.equal(fresh.isToday, true);
  assert.equal(fresh.name, `${today}-2.mp4`);
  assert.equal(timeMachineState(fresh).kind, 'play');
  const part = await fetch(`${on}${String(fresh.url)}`, { headers: { range: 'bytes=2-5' } });
  assert.equal(part.status, 206);
  assert.equal(await part.text(), '2345');
  // The server isn't there: the window says it couldn't reach the office.
  assert.deepEqual(timeMachineState(null), { kind: 'error' });
});

test('the time machine serves only timelapses from its own folder', async (t) => {
  const dir = filmFolder(t);
  const on = await startOffice(t, { ...NO_FEATURES, doraemon: true });
  const outside = mkdtempSync(path.join(os.tmpdir(), 'office-outside-'));
  t.after(() => rmSync(outside, { recursive: true, force: true }));
  writeFileSync(path.join(outside, 'secret.mp4'), 'secret');
  symlinkSync(path.join(outside, 'secret.mp4'), path.join(dir, '2026-10-01.mp4'));
  film(dir, 'notes.mp4');
  film(dir, '2026-10-02.mov');
  for (const name of ['2026-10-01.mp4', 'notes.mp4', '2026-10-02.mov', '..%2Fsecret.mp4', '%2E%2E/secret.mp4']) {
    assert.equal((await fetch(`${on}${DORAEMON_TIMELAPSE.video}${name}`)).status, 404, name);
  }
  assert.equal(latestTimelapse(dir), undefined);
  // One still being written isn't picked.
  writeFileSync(path.join(dir, `${localDate()}.mp4`), 'growing');
  assert.equal(latestTimelapse(dir), undefined);
});

test('哆啦A梦 is in the same place in every browser, and keeps to his patch of open floor', () => {
  const a = DORAEMON_AREA;
  // His body (0.35 m round where he stands) off every aisle the floor keeps clear, and nothing the office
  // stands on the floor there: every point of his patch is walkable on the floor's map, and no seat is within a meter of it.
  for (const { name, box } of AISLES) assert.ok(a.maxX + 0.35 <= box.minX || a.minX - 0.35 >= box.maxX || a.maxZ + 0.35 <= box.minZ || a.minZ - 0.35 >= box.maxZ, name);
  const nav = officeNav();
  for (let x = a.minX - 0.4; x <= a.maxX + 0.4; x += 0.2) for (let z = a.minZ - 0.4; z <= a.maxZ + 0.4; z += 0.2) assert.ok(nav.walkable(x, z), `${x}, ${z}`);
  // Not in the way of the long table at its longest (every seat taken, three tables), its chairs, the meeting room or the stairs.
  const full = layoutFor(TABLE_CAPACITY, true);
  for (let x = a.minX; x <= a.maxX; x += 0.1) for (let z = a.minZ; z <= a.maxZ; z += 0.1) assert.ok(!inTableWay(full, x, z), `table at ${x}, ${z}`);
  assert.ok(a.maxX < MEETING_ROOM.minX - 2 || a.maxZ < MEETING_ROOM.minZ - 0.5, 'his patch is clear of the expanded room on either axis');
  assert.ok(a.maxZ < STAIRS.minZ - 2);
  for (const s of [...SEATS, ...TABLE_SEATS, ...SEATING.filter((s) => !s.roof && s.y === 0)]) {
    const nearX = Math.max(a.minX, Math.min(s.x, a.maxX));
    const nearZ = Math.max(a.minZ, Math.min(s.z, a.maxZ));
    assert.ok(Math.hypot(s.x - nearX, s.z - nearZ) > 1, s.id);
  }
});

test('哆啦A梦 is always up to something: he walks the floor between spots, eats, shows gadgets and flies, the same in every browser', () => {
  const start = Date.UTC(2026, 9, 3, 9);
  // The stairs' mouth he never sets foot in; the long way down to it he may cross, but never stops on.
  const mouth = AISLES.filter((x) => /(along|foot of) the stairs/.test(x.name)).map((x) => x.box);
  const way = AISLES.find((x) => x.name === 'down to the stairs')!.box;
  const off = (box: { minX: number; maxX: number; minZ: number; maxZ: number }, x: number, z: number) => x + 0.35 < box.minX || x - 0.35 > box.maxX || z + 0.35 < box.minZ || z - 0.35 > box.maxZ;
  // Every kind of floor: the old desks built out, a project's table, and the lobby, which seats nobody, with the counselor's corner, and as the office lays it out, with its dressing room, dice table, capsule machine, photo booth and boss's corner too.
  for (const shape of [0, 1, 2, layoutFor(6, true), { ...layoutFor(6, true), counselor: true }, layoutFor(0, false), { ...layoutFor(0, false), counselor: true }, { ...layoutFor(0, false), counselor: true, wardrobe: true, dice: true, gacha: true }, { ...layoutFor(0, false), counselor: true, wardrobe: true, dice: true, gacha: true, photo: true }, { ...layoutFor(0, false), counselor: true, wardrobe: true, dice: true, gacha: true, photo: true, bossCorner: true }, layoutFor(TABLE_CAPACITY, true)]) {
    const nav = officeNav(shape);
    const table = typeof shape === 'object' ? shape : undefined;
    for (const floor of ['herdr-all', 'lobby', 'demo-project']) {
      const seed = floorSeed(floor);
      assert.deepEqual(doraemonAt(seed, start + 123_456, nav), doraemonAt(seed, start + 123_456, officeNav(shape)));
      const day = doraemonDay(seed, nav);
      const seen = new Set<string>();
      const flights = new Set<string>();
      const spots = new Set<string>();
      let walking = 0;
      let samples = 0;
      let was = doraemonAt(seed, start, nav);
      for (let ms = start; ms < start + day.length * 1000; ms += 250) {
        const p = doraemonAt(seed, ms, nav);
        samples++;
        seen.add(p.doing);
        if (p.doing === 'walk') walking++;
        if (p.doing === 'fly') flights.add(p.flight);
        if (p.doing !== 'walk' && p.doing !== 'fly') spots.add(`${p.x.toFixed(1)},${p.z.toFixed(1)}`);
        const at = `${floor} ${p.doing} at ${p.x.toFixed(2)}, ${p.z.toFixed(2)}, ${p.y.toFixed(2)} up`;
        // He never jumps: on foot no faster than he walks, in the air no faster than a quick flight.
        assert.ok(Math.hypot(p.x - was.x, p.z - was.z) <= (p.y > 0 || was.y > 0 ? 3 : WALK_SPEED * 1.01) * 0.25 + 1e-6, at);
        was = p;
        if (p.y < 0.05) {
          // On the floor: every point of his body walkable, and never at the table, its chairs, the stairs or the meeting room.
          for (const [dx, dz] of [[0, 0], [0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3]]) assert.ok(nav.walkable(p.x + dx, p.z + dz), at);
          if (table) assert.ok(!inTableWay(table, p.x, p.z), at);
          for (const box of mouth) assert.ok(off(box, p.x, p.z), at);
          if (p.doing !== 'walk') assert.ok(off(way, p.x, p.z), at);
          assert.ok(p.x + 0.35 < MEETING_ROOM.minX || p.z + 0.35 < MEETING_ROOM.minZ, at);
        } else {
          // In the air: under the ceiling, out of the loft and its glass, and over open floor.
          assert.ok(p.y + 1.3 < WALL_HEIGHT, at);
          const underLoft = p.x + 0.35 > LOFT.minX && p.z + 0.35 > LOFT.minZ;
          assert.ok(!underLoft || p.y + 1.25 < LOFT.y - 0.3, at);
          assert.ok(nav.walkable(p.x, p.z), at);
        }
      }
      assert.deepEqual([...seen].sort(), ['eat', 'fly', 'gadget', 'stand', 'walk'], floor);
      assert.ok(spots.size >= 4, `${floor}: ${[...spots]}`);
      assert.ok(walking / samples < 0.6, `${floor} walks ${walking}/${samples}`);
      assert.ok(flights.size >= 1);
    }
  }
});

test('哆啦A梦 waits for a dog in his way and goes round it, and steps back off anyone who walks into him', () => {
  const open = () => true;
  const dog = { x: 0, z: 2 };
  let at = { x: 0, z: 0 };
  let waited = 0;
  let nearest = Infinity;
  for (let i = 0; i < 60 * 12; i++) {
    const s = steer(at, { x: 0, z: 4 }, WALK_SPEED / 60, 1 / 60, waited, [dog], open);
    at = s;
    waited = s.waited;
    nearest = Math.min(nearest, Math.hypot(at.x - dog.x, at.z - dog.z));
  }
  assert.ok(nearest > KEEP * 0.95, `came within ${nearest}`);
  assert.ok(Math.hypot(at.x, at.z - 4) < 0.05, `stuck at ${at.x}, ${at.z}`);
  // Someone walks right up into him where he stands: he's pushed back, but only where he can stand.
  let me = { x: 0, z: 0 };
  for (let i = 0; i < 60; i++) me = steer(me, me, 0, 1 / 60, 0, [{ x: 0.3, z: 0 }], open);
  assert.ok(Math.hypot(me.x - 0.3, me.z) > KEEP - 0.01, `${me.x}`);
  const wall = steer({ x: 0, z: 0 }, { x: 0, z: 0 }, 0, 1 / 60, 0, [{ x: 0.3, z: 0 }], () => false);
  assert.deepEqual([wall.x, wall.z], [0, 0]);
});

test('哆啦A梦 never walks into you: he goes round you a body away, and backs off when you walk up to him', () => {
  const open = () => true;
  assert.ok(YOU_KEEP >= 0.9);
  // You standing just off his way (where he used to brush past your eyes), and right in it.
  for (const you of [{ x: 0.85, z: 2 }, { x: 0.3, z: 2 }]) {
    let at = { x: 0, z: 0 };
    let waited = 0;
    let nearest = Infinity;
    for (let i = 0; i < 60 * 20; i++) {
      const s = steer(at, { x: 0, z: 4 }, WALK_SPEED / 60, 1 / 60, waited, gather([], [], [], you), open);
      at = s;
      waited = s.waited;
      nearest = Math.min(nearest, Math.hypot(at.x - you.x, at.z - you.z));
    }
    assert.ok(nearest > YOU_KEEP - 0.05, `you at ${you.x}: came within ${nearest}`);
    assert.ok(Math.hypot(at.x, at.z - 4) < 0.05, `stuck at ${at.x}, ${at.z}`);
  }
  // You walk up into him where he stands: he backs off to a body away from you.
  let me = { x: 0, z: 0 };
  for (let i = 0; i < 60 * 2; i++) me = steer(me, me, 0, 1 / 60, 0, gather([], [], [], { x: 0.4, z: 0 }), open);
  assert.ok(Math.hypot(me.x - 0.4, me.z) > YOU_KEEP - 0.01, `${me.x}`);
});

test('in first person 哆啦A梦 keeps far enough off to be seen whole, and holds out a dorayaki from there; in third, a meter as before', () => {
  const open = () => true;
  assert.equal(youKeep('third'), YOU_KEEP);
  const first = youKeep('first');
  assert.ok(first >= 1.5, `${first}`);
  // You walk up into him in first person: he backs off to that far from your eyes.
  let me = { x: 0, z: 0 };
  for (let i = 0; i < 60 * 3; i++) me = steer(me, me, 0, 1 / 60, 0, gather([], [], [], { x: 0.4, z: 0 }, first), open);
  assert.ok(Math.hypot(me.x - 0.4, me.z) > first - 0.01, `${me.x}`);
  // Standing as near as he lets you come, and a little further, he still hands you one.
  const g = new Greeter();
  let gave = 0;
  for (let t = 0; t < 6; t += 0.05) if (g.update(t, first + 0.4, true, first).gave) gave++;
  assert.equal(gave, 1);
});

test('哆啦A梦 turns to wave when you come up to him, and holds out a dorayaki once you stay close', () => {
  const g = new Greeter();
  const far = g.update(0, 8, true);
  assert.equal(far.wave, 0);
  const seen = g.update(1, 3, true);
  assert.ok(seen.hold && seen.look && seen.wave >= 0);
  assert.ok(g.update(2, 3, true).wave > 0.3);
  let gave = 0;
  let offered = false;
  for (let t = 3.5; t < 9; t += 0.05) {
    const r = g.update(t, 1.2, true);
    offered ||= r.offer > 0;
    if (r.gave) gave++;
  }
  assert.ok(offered);
  assert.equal(gave, 1);
  // Flying, he doesn't stop for you.
  const busy = new Greeter();
  const r = busy.update(0, 1, false);
  assert.ok(!r.hold && r.wave === 0 && r.offer === 0);
});

test('every word 哆啦A梦 uses is in both dictionaries', () => {
  const dir = path.join(import.meta.dirname, '../src/client/features/doraemon');
  const keys = new Set<string>();
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.ts'))) {
    for (const m of readFileSync(path.join(dir, file), 'utf8').matchAll(/\btrf?\(\s*"((?:[^"\\]|\\.)*)"/g)) keys.add(m[1]);
  }
  for (const key of keys) {
    for (const [name, dict] of [['zh-CN', chinese], ['en', english]] as const) {
      const text = (dict.messages as Record<string, string>)[key];
      assert.ok(text, `${name} is missing ${key}`);
    }
  }
});
