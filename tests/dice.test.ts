// The lobby's dice table (shared/dice.ts) through the real entrances. In the visitor office a visitor's throw
// reaches everyone in the lobby with the same faces, one throw at a time, from the lobby only, and nothing a
// visitor sends can name the faces; whoever walks in afterwards finds the dice on the last throw. In the herdr
// office a guest at the LAN door and the boss see the same throw, and a guest who comes in later sees it too.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import { DICE_FLOOR, DICE_ROLL_MS, DICE_TABLE } from '../src/shared/dice.js';
import { visitorVerdict } from '../src/shared/visitor.js';
import { startVisitorServer } from '../src/server/visitor/server.js';
import { lanAsset } from '../src/server/lan-visitor/http.js';
import { lanOffice } from './support/lan-visitor-office.js';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function connect(t: test.TestContext, url: string, origin: string, name: string) {
  const ws = new WebSocket(`${url}/ws?name=${name}`, { origin });
  const inbox: any[] = [];
  ws.on('message', (raw) => inbox.push(JSON.parse(raw.toString())));
  t.after(() => ws.terminate());
  await new Promise<void>((resolve, reject) => { ws.once('open', () => resolve()); ws.once('error', reject); });
  const until = async (fn: (m: any) => boolean, what: string, ms = 5000) => {
    const end = Date.now() + ms;
    while (!inbox.some(fn) && Date.now() < end) await sleep(10);
    const found = inbox.find(fn);
    assert.ok(found, `${name}: ${what}`);
    return found;
  };
  const welcome = await until((m) => m.t === 'welcome', 'is welcomed');
  const throws = () => inbox.filter((m) => m.t === 'dice.rolled');
  return { ws, inbox, until, welcome, throws, id: welcome.you as string, send: (msg: object) => ws.send(JSON.stringify(msg)) };
}

const isThrow = (m: any) => Array.isArray(m.faces) && m.faces.length === 2 && m.faces.every((f: number) => Number.isInteger(f) && f >= 1 && f <= 6) && Number.isInteger(m.seed) && Number.isFinite(m.from) && typeof m.by === 'string' && m.by.length > 0;
/** Which way someone standing `dx`, `dz` off the table's middle is from it, as a throw says (0 = +z). */
const side = (dx: number, dz: number) => Math.atan2(dx, dz);

test('a visitor throws the dice in the visitor office: everyone in the lobby sees the same throw, one at a time, and only the lobby has the table', async (t) => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'office-dice-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const publicDir = path.join(home, 'public');
  mkdirSync(publicDir);
  writeFileSync(path.join(publicDir, 'index.html'), '<!doctype html><html><head></head><body></body></html>');
  const office = await startVisitorServer({ port: 0, publicDir, stateDir: path.join(home, 'state'), seed: 7 });
  t.after(() => office.shutdown());
  const url = `ws://127.0.0.1:${office.port}`, origin = `http://127.0.0.1:${office.port}`;
  const a = await connect(t, url, origin, 'Ada'), b = await connect(t, url, origin, 'Bo'), c = await connect(t, url, origin, 'Cy');
  assert.deepEqual([a.welcome.floor, b.welcome.floor], [DICE_FLOOR, DICE_FLOOR], 'visitors arrive in the lobby');
  // The lobby's table carries the dice table, so the page puts it up and the walking grid keeps round it there.
  assert.equal(a.welcome.plan.table.dice, true);
  c.send({ t: 'floor.go', floor: 'herdr-project-aurora-notes' });
  const away = await c.until((m) => m.t === 'floor.enter' && m.floor === 'herdr-project-aurora-notes', 'goes up to a project floor');
  assert.equal(away.plan.table.dice, undefined, 'no dice table up there');
  assert.equal(away.dice, undefined, 'and no throw to show');
  assert.equal(a.welcome.dice, undefined, 'nobody has thrown yet');

  // Ada steps up to the table's north-east corner and throws: the dice come from her side.
  a.send({ t: 'move', x: DICE_TABLE.x + 1, y: 0, z: DICE_TABLE.z - 1, rotY: 0, moving: false });
  a.send({ t: 'dice.roll' });
  const seen = await b.until((m) => m.t === 'dice.rolled', 'sees Ada throw');
  const own = await a.until((m) => m.t === 'dice.rolled', 'sees her own throw');
  assert.ok(isThrow(seen), JSON.stringify(seen));
  assert.deepEqual(own, seen, 'the same faces, the same tumble, the same thrower for everyone');
  assert.ok(Math.abs(seen.from - side(1, -1)) < 0.01, `thrown from ${seen.from}, not from where Ada stands`);
  assert.equal(seen.by, a.welcome.peers.find((p: any) => p.id === a.id)?.name ?? seen.by);

  // While it tumbles, nobody throws again: not Bo, and not Ada a second time. Nothing a visitor sends names the faces.
  b.send({ t: 'dice.roll' });
  a.send({ t: 'dice.roll' });
  assert.equal(visitorVerdict('dice.rolled'), 'refuse');
  a.send({ t: 'dice.rolled', faces: [6, 6], seed: 1, from: 0, by: 'Ada' });
  // A throw from a floor without the table goes nowhere.
  c.send({ t: 'dice.roll' });
  await sleep(600);
  assert.equal(b.throws().length, 1, 'one throw at a time, and none forged');
  assert.equal(a.throws().length, 1);
  assert.equal(c.throws().length, 0, 'not from the project floor, and not to it');

  // Once the dice have landed, the next throw goes: Bo's this time, and the same for Ada.
  await sleep(DICE_ROLL_MS);
  b.send({ t: 'dice.roll' });
  const next = await a.until((m) => m.t === 'dice.rolled' && m !== own, "sees Bo's throw");
  assert.ok(isThrow(next));
  assert.deepEqual((await b.until((m) => m.t === 'dice.rolled' && m !== seen, 'sees his own throw')), next);
  await sleep(300);
  assert.equal(c.throws().length, 0, 'the project floor hears none of it');

  // Whoever comes into the lobby afterwards finds the dice on the last throw: Dee walking in, Cy coming back down.
  const { t: _, ...last } = next;
  assert.ok(Number.isFinite(last.at) && last.at <= Date.now(), 'the throw says when');
  const d = await connect(t, url, origin, 'Dee');
  assert.deepEqual(d.welcome.dice, last, 'Dee walks in to the last throw');
  c.send({ t: 'floor.go', floor: DICE_FLOOR });
  const back = await c.until((m) => m.t === 'floor.enter' && m.floor === DICE_FLOOR, 'comes back down to the lobby');
  assert.deepEqual(back.dice, last, 'Cy comes back to the last throw');
});

test('in the herdr office a guest at the LAN door throws, and the boss in the lobby sees the same throw; the boss can throw too', async (t) => {
  const office = await lanOffice();
  t.after(office.cleanup);
  const boss = await connect(t, `ws://127.0.0.1:${office.port}`, `http://127.0.0.1:${office.port}`, 'Boss');
  const guest = await connect(t, `ws://127.0.0.1:${office.lanPort}`, `http://127.0.0.1:${office.lanPort}`, 'Guest');
  assert.deepEqual([boss.welcome.floor, guest.welcome.floor], [DICE_FLOOR, DICE_FLOOR]);
  assert.equal(boss.welcome.plan.table.dice, true, 'the herdr lobby has the dice table');
  assert.equal(guest.welcome.plan.table.dice, true, 'and the LAN door shows it to the guest');

  guest.send({ t: 'dice.roll' });
  const seen = await boss.until((m) => m.t === 'dice.rolled', "sees the guest's throw");
  assert.ok(isThrow(seen));
  const atDoor = await guest.until((m) => m.t === 'dice.rolled', 'sees the throw at the LAN door');
  assert.deepEqual(atDoor, seen);
  assert.ok(!guest.inbox.some((m) => m.t === 'toast' && /view-only|visitor mode/.test(m.text ?? '')), 'nothing refused');

  // The boss's page watches herdr, and throwing is one of the things it may do there.
  await sleep(DICE_ROLL_MS + 600);
  boss.send({ t: 'dice.roll' });
  const bosses = await guest.until((m) => m.t === 'dice.rolled' && m !== atDoor, "sees the boss's throw");
  assert.ok(isThrow(bosses));
  assert.deepEqual(await boss.until((m) => m.t === 'dice.rolled' && m !== seen, 'sees the throw'), bosses);

  // A guest who comes in at the LAN door afterwards finds the dice on the boss's throw, and nothing else of it.
  const later = await connect(t, `ws://127.0.0.1:${office.lanPort}`, `http://127.0.0.1:${office.lanPort}`, 'Later');
  const { t: _, ...last } = bosses;
  assert.deepEqual(later.welcome.dice, last);
  assert.deepEqual(Object.keys(later.welcome.dice).sort(), ['at', 'by', 'faces', 'from', 'seed']);
});

test('a guest at the LAN door can download the table and chairs to draw, not just the dice', () => {
  // The models the dice table registers (client/features/dice/assets.ts), under the names Vite builds them as.
  const source = readFileSync(new URL('../src/client/features/dice/assets.ts', import.meta.url), 'utf8');
  const models = [...source.matchAll(/models\/[\w-]+\/([\w-]+)\.glb\?url/g)].map((m) => m[1]);
  assert.deepEqual(models, ['tableRound', 'chair']);
  for (const name of models) assert.ok(lanAsset(`/assets/${name}-Ab12_cd-3.glb`), `${name}: the LAN door refuses it, so a guest sees the dice float`);
});
