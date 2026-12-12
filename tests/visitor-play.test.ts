// What a visitor can do in the visitor office, from the real entrance: two browsers' sockets on a
// running visitor server, and every message a visitor may send (shared/visitor.ts) sent through one of
// them, with what the other sees. The demo's words come in each visitor's own language.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import { ROOF } from '../src/shared/rooftop.js';
import { VISITOR_ALLOWED, visitorVerdict } from '../src/shared/visitor.js';
import { handlers } from '../src/server/visitor/handlers.js';
import { startVisitorServer } from '../src/server/visitor/server.js';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('a visitor walks in, sees the demo in their own language, and everything a visitor may do reaches the others', async (t) => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'office-visitor-play-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const publicDir = path.join(home, 'public');
  mkdirSync(publicDir);
  writeFileSync(path.join(publicDir, 'index.html'), '<!doctype html><html><head></head><body></body></html>');
  const office = await startVisitorServer({ port: 0, publicDir, stateDir: path.join(home, 'state'), seed: 7 });
  t.after(() => office.shutdown());
  const base = `127.0.0.1:${office.port}`;

  const visit = async (name: string, headers: Record<string, string>) => {
    const ws = new WebSocket(`ws://${base}/ws?name=${name}`, { headers });
    const inbox: any[] = [];
    ws.on('message', (raw) => inbox.push(JSON.parse(raw.toString())));
    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => resolve());
      ws.once('error', reject);
    });
    t.after(() => ws.terminate());
    const until = async (fn: (m: any) => boolean, what: string) => {
      const deadline = Date.now() + 5000;
      while (!inbox.some(fn) && Date.now() < deadline) await sleep(10);
      const found = inbox.find(fn);
      assert.ok(found, `${name}: ${what}`);
      return found;
    };
    const welcome = await until((m) => m.t === 'welcome', 'is welcomed');
    return { ws, inbox, until, welcome, id: welcome.you as string, send: (msg: object) => ws.send(JSON.stringify(msg)) };
  };

  // The server has a handler for exactly what a visitor may send, and the page sends nothing else.
  assert.deepEqual(Object.keys(handlers).sort(), [...VISITOR_ALLOWED].sort());
  for (const type of VISITOR_ALLOWED) assert.equal(visitorVerdict(type), 'allow');
  for (const type of ['desk.reply', 'desk.jump', 'live.input', 'term.input', 'worker.spawn', 'worker.prompt', 'queue.add', 'theme.set', 'dog.name', 'desk.label', 'decor.add', 'cabinet.play', 'cabinet.frame', 'cabinet.leave']) assert.equal(visitorVerdict(type), 'refuse', type);

  // One browser set to Chinese (it says so in its cookie), one to English (its Accept-Language).
  const zh = await visit('Lin', { cookie: 'office-lang=zh-CN', 'accept-language': 'en-US' });
  const en = await visit('Sam', { 'accept-language': 'en-US,en;q=0.9' });
  assert.deepEqual(zh.welcome.floors.map((f: any) => f.id), ['herdr-all', 'herdr-project-aurora-notes', 'herdr-project-sample-shop', 'herdr-project-trail-api']);
  assert.equal(zh.welcome.floors.reduce((n: number, f: any) => n + f.workers, 0), 19, 'nineteen demo employees in the building');
  // The dispatcher machine is told it has a record to read (the demo's), so it spins, pays out and doesn't say it is unplugged.
  await zh.until((m) => m.t === 'dispatcher.state' && m.connected === true, 'hears that the dispatcher machine is on');
  // The elevator shows each demo floor by its name only, with no line under it saying what the project is.
  assert.deepEqual([...zh.welcome.floors, ...en.welcome.floors].map((f: any) => f.about), Array(8).fill(undefined));
  // Each floor's team sits at one long table, as long as the team; the lobby has the dice table too (shared/dice.ts).
  assert.deepEqual(zh.welcome.plan, { wing: 0, labels: {}, table: { sides: 3, head: false, dice: true } });
  assert.ok(zh.welcome.workers.every((w: any) => /^table-1-[ns]-\d$/.test(w.deskId)));
  assert.ok(zh.welcome.floors.every((f: any) => f.addedBy === 'herdr' && f.dir === ''));
  assert.equal(zh.welcome.floors[0].name, '大厅');
  assert.equal(en.welcome.floors[0].name, 'Lobby');
  assert.equal(zh.welcome.floor, 'herdr-all');
  assert.equal(zh.welcome.workers.length, 3);
  for (const w of [...zh.welcome.workers, ...en.welcome.workers]) assert.equal(w.createdBy, 'herdr');
  assert.ok(zh.welcome.workers.every((w: any) => /[一-鿿]/.test(w.topic)), 'Chinese topics for the Chinese page');
  assert.ok(en.welcome.workers.every((w: any) => /^[\x20-\x7e]+$/.test(w.topic)), 'English topics for the English page');
  assert.deepEqual(zh.welcome.workers.map((w: any) => w.id), en.welcome.workers.map((w: any) => w.id), 'the same employees for both');
  // Demo visitors are not authorized to see the employees' screens.
  assert.ok(!zh.inbox.some(m => m.t === 'screen'));
  // The boards answer in the page's language too.
  const board = async (cookie: string) => (await (await fetch(`http://${base}/linear/board?floor=herdr-project-aurora-notes`, { headers: { cookie } })).json()) as any;
  assert.equal((await board('office-lang=zh-CN')).note, '演示数据');
  assert.equal((await board('office-lang=en')).note, 'Demo data');

  // ---- Walking about and talking ----
  zh.send({ t: 'ping', at: 5 });
  await zh.until((m) => m.t === 'pong' && m.at === 5, 'ping is answered');
  zh.send({ t: 'move', x: 3, y: 0, z: 4, rotY: 1, moving: true });
  await en.until((m) => m.t === 'peer.move' && m.id === zh.id && m.x === 3, 'sees Lin move');
  zh.send({ t: 'profile', name: 'Lin Two', color: '#06d6a0', look: { skin: 1, hair: 2, style: 3 } });
  await en.until((m) => m.t === 'peer.update' && m.peer.name === 'Lin Two' && m.peer.color === '#06d6a0', 'sees Lin\'s new name');
  zh.send({ t: 'doing', what: 'reading a card' });
  await en.until((m) => m.t === 'peer.update' && m.peer.doing === 'reading a card', 'sees what Lin has open');
  zh.send({ t: 'act', smoke: true });
  await en.until((m) => m.t === 'peer.act' && m.id === zh.id && m.smoke === true, 'sees Lin light up');
  zh.send({ t: 'sit', seat: 'couch:1' });
  await en.until((m) => m.t === 'peer.update' && m.peer.seat === 'couch:1', 'sees Lin sit down');
  zh.send({ t: 'emote', emote: 'wave' });
  await en.until((m) => m.t === 'peer.emote' && m.id === zh.id && m.emote === 'wave', 'sees Lin wave');
  zh.send({ t: 'chat', text: '你好' });
  await en.until((m) => m.t === 'chat' && m.text === '你好' && m.name === 'Lin Two', 'reads what Lin typed');
  // Voice: who is in it and muted goes round, and the browsers' call set-up is passed on to the one it is for.
  zh.send({ t: 'voice', voice: true, muted: true, sharing: false });
  await en.until((m) => m.t === 'peer.update' && m.peer.id === zh.id && m.peer.voice === true && m.peer.muted === true, 'sees Lin join voice');
  zh.send({ t: 'rtc', to: en.id, data: { description: { type: 'offer', sdp: 'v=0' } } });
  assert.deepEqual((await en.until((m) => m.t === 'rtc' && m.from === zh.id, 'gets Lin\'s offer')).data, { description: { type: 'offer', sdp: 'v=0' } });
  assert.equal(zh.welcome.ice[0].urls[0], 'stun:stun.l.google.com:19302');

  // ---- The pets, the ball, the cars, the jukebox and the gong ----
  zh.send({ t: 'dog.pet' });
  zh.send({ t: 'cat.pet' });
  zh.send({ t: 'ball.take' });
  await en.until((m) => m.t === 'ball' && m.ball.holder === zh.id, 'sees Lin pick the ball up');
  zh.send({ t: 'ball.throw', x: 0, y: 1.5, z: 0, vx: 1, vy: 2, vz: 1 });
  await en.until((m) => m.t === 'ball' && m.ball.holder === undefined && m.ball.shot, 'sees Lin throw it');
  zh.send({ t: 'car.enter', car: 0, seat: 'driver' });
  await en.until((m) => m.t === 'cars' && m.cars[0].driver === zh.id, 'sees Lin get in a car');
  zh.send({ t: 'car.drive', car: 0, x: 1, z: 1, rotY: 0, speed: 2, steer: 0 });
  await en.until((m) => m.t === 'car.move' && m.car === 0, 'sees the car move');
  zh.send({ t: 'car.honk' });
  await en.until((m) => m.t === 'car.honk' && m.car === 0, 'hears it honk');
  zh.send({ t: 'car.leave' });
  await en.until((m) => m.t === 'cars' && !m.cars[0].driver, 'sees Lin get out');
  zh.send({ t: 'jukebox.play', track: 'coffee-break' });
  assert.equal((await en.until((m) => m.t === 'jukebox' && m.state.on, 'hears the jukebox')).state.track, 'coffee-break');
  await sleep(1600);
  zh.send({ t: 'jukebox.skip' });
  await en.until((m) => m.t === 'jukebox' && m.state.track === 'late-commit', 'hears the next tune');
  await sleep(1600);
  zh.send({ t: 'jukebox.stop' });
  await en.until((m) => m.t === 'jukebox' && !m.state.on, 'hears it stop');
  zh.send({ t: 'gong' });
  await en.until((m) => m.t === 'gong' && m.why === 'hit' && m.by === 'Lin Two', 'hears the gong');

  // Unauthorized attempts use the real security path and retain the connection.
  const worker = zh.welcome.workers[0].id as string;
  zh.send({ t: 'desk.card', workerId: worker });
  zh.send({ t: 'live.open', workerId: worker });
  await zh.until(m => m.t === 'guard.escort' && m.phase === 'start', 'is escorted');
  assert.ok(!zh.inbox.some(m => m.t === 'desk.card' || m.t === 'live.frame'));
  assert.equal((await fetch(`http://${base}/staff/doc?w=${worker}&k=task&t=anything`)).status, 403);
  const done = Date.now() + 8000;
  while (!zh.inbox.some(m => m.t === 'guard.escort' && m.phase === 'done') && Date.now() < done) await sleep(10);
  assert.ok(zh.inbox.some(m => m.t === 'guard.escort' && m.phase === 'done'));
  assert.equal(zh.ws.readyState, WebSocket.OPEN);

  // ---- The elevator, and the roof ----
  en.send({ t: 'floor.go', floor: 'herdr-project-sample-shop' });
  const enter = await en.until((m) => m.t === 'floor.enter' && m.floor === 'herdr-project-sample-shop', 'arrives on another floor');
  assert.equal(enter.workers.length, 5);
  assert.deepEqual(enter.plan.table, { sides: 5, head: false });
  assert.ok(enter.workers.every((w: any) => /^[\x20-\x7e]*$/.test(w.topic ?? '')));

  // ---- The meeting room: the demo's reviews, each in the visitor's language, and a file of one ----
  const rooms = {} as Record<'zh' | 'en', any>;
  for (const [lang, cookie] of [['zh', 'office-lang=zh-CN'], ['en', 'office-lang=en']] as const) {
    const reply = await fetch(`http://${base}/meetings/room`, { headers: { cookie } });
    assert.equal(reply.headers.get('cache-control'), 'no-store');
    rooms[lang] = await reply.json();
    assert.equal(rooms[lang].on, true);
    assert.deepEqual(await (await fetch(`http://${base}/meetings/room?v=${rooms[lang].v}`, { headers: { cookie } })).json(), { same: true }, 'the page already has this version');
  }
  assert.notEqual(rooms.zh.v, rooms.en.v);
  assert.deepEqual(await (await fetch(`http://${base}/meetings/doc?t=nothing`)).json(), { error: 'stale' });
  await zh.until((m) => m.t === 'peer.update' && m.peer.id === en.id && m.peer.floor === 'herdr-project-sample-shop', 'sees Sam leave for another floor');
  en.send({ t: 'floor.go', floor: 'no-such-floor' });
  await en.until((m) => m.t === 'toast' && m.text === 'No such floor', 'is told there is no such floor');
  for (const v of [zh, en]) v.send({ t: 'floor.go', floor: ROOF });
  await zh.until((m) => m.t === 'floor.enter' && m.floor === ROOF, 'rides up to the roof');
  await en.until((m) => m.t === 'floor.enter' && m.floor === ROOF, 'rides up to the roof');
  zh.send({ t: 'act', throwing: 'darts' });
  await en.until((m) => m.t === 'peer.act' && m.throwing === 'darts', 'sees Lin step up to the dart board');
  zh.send({ t: 'toss', game: 'darts', u: 0.1, v: 0.1, stick: true, n: 1 });
  await en.until((m) => m.t === 'toss' && m.id === zh.id && m.game === 'darts', 'sees the dart land');
  zh.send({ t: 'horn' });
  await en.until((m) => m.t === 'horn' && m.by === 'Lin Two', 'hears the air horn');
});
