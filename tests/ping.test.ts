// Regression and security checks through real WebSocket and HTTP entrances.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import WebSocket from 'ws';
import http from 'node:http';
import { awayOffice, until } from './support/away-office.js';
import { startVisitorServer } from '../src/server/visitor/server.js';
import { featuresFromEnv, NO_FEATURES } from '../src/shared/features.js';

const pause = (ms = 320) => new Promise(r => setTimeout(r, ms));
const ping = (overrides: object = {}) => ({ t: 'ping.send', kind: 'danger', at: [1, 0, 2], target: { type: 'ground' }, ...overrides });
const seen = (c: { inbox: any[] }) => c.inbox.filter(m => m.t === 'ping');

test('observer signals reject bad input, pace each connection, stay on the floor, and make no herdr call', async t => {
  const o = await awayOffice(t, { owl: false });
  const boss = await o.connect(), guest = await o.connect('Guest', false), other = await o.connect('Other', false);
  const { ROOF } = await import('../src/shared/rooftop.js');
  await other.send({ t: 'floor.go', floor: ROOF });
  const actions = [...o.acts];
  let notifications = 0; o.server.herdr.sendToMainPane = async () => { notifications++; return { ok: true }; };
  for (const bad of [{ kind: 'bad' }, { at: [0, null, 1] }, { at: [0, 1] }, { at: ['1', 0, 1] }, { at: [0, 1, 2, 3] }]) await boss.send(ping(bad));
  boss.ws.send('{"t":"ping.send","kind":"danger","at":[0,1e999,1],"target":{"type":"ground"}}');
  await boss.send({ t: 'ping', at: 99 });
  assert.equal(seen(boss).length, 0);
  await boss.send(ping()); await until(() => seen(guest).length === 1);
  assert.equal(seen(boss).length, 1); assert.equal(seen(other).length, 0);
  assert.equal(seen(guest)[0].from, 'Away Test Boss');
  assert.ok(seen(guest)[0].id); assert.ok(Number.isFinite(seen(guest)[0].ts));
  await boss.send(ping()); assert.equal(seen(boss).length, 1);
  await guest.send(ping({ kind: 'assist' })); await until(() => seen(boss).length === 2);
  await pause();
  // The one employee, a pane with no agent name, sits on 其他, not in the lobby: the boss and the guest go up to it.
  for (const c of [boss, guest]) { await c.send({ t: 'floor.go', floor: 'herdr-other' }); await until(() => c.inbox.some(m => m.t === 'floor.enter' && m.floor === 'herdr-other')); }
  await boss.send(ping({ target: { type: 'worker', id: boss.inbox.findLast(m => m.t === 'floor.enter').workers[0].id } }));
  await until(() => seen(guest).length === 3);
  assert.equal(seen(guest).at(-1).target.type, 'worker');
  assert.deepEqual(o.acts, actions, 'signals never act on herdr, including employee targets');
  assert.equal(notifications, 0);
  await pause(); await boss.send(ping({ target: { type: 'worker', id: 'not-here' } }));
  assert.deepEqual(seen(boss).at(-1).target, { type: 'ground' });
  if (process.env.PING_EVIDENCE) writeFileSync(path.join(process.env.PING_EVIDENCE, 'observer-transport.json'), JSON.stringify({ base: o.base, signedBoss: seen(boss), unsignedGuest: seen(guest), otherFloor: seen(other), herdrActionsUnchanged: true, notifications }, null, 2));
});

test('visitors exchange signals, with private assets off and no private asset route', async t => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'office-ping-visitor-')); t.after(() => rmSync(home, { recursive: true, force: true }));
  const publicDir = path.join(home, 'public'); mkdirSync(publicDir); writeFileSync(path.join(publicDir, 'index.html'), '<head></head>');
  const office = await startVisitorServer({ port: 0, publicDir, stateDir: path.join(home, 'state') }); t.after(() => office.shutdown());
  const base = `http://127.0.0.1:${office.port}`;
  async function connect(name: string) {
    const ws = new WebSocket(base.replace('http', 'ws') + '/ws?name=' + name); const inbox: any[] = [];
    ws.on('message', raw => inbox.push(JSON.parse(raw.toString()))); t.after(() => ws.terminate());
    await until(() => inbox.some(m => m.t === 'welcome'));
    async function send(msg: object) { const at = Math.random(); ws.send(JSON.stringify(msg)); ws.send(JSON.stringify({ t: 'ping', at })); await until(() => inbox.some(m => m.t === 'pong' && m.at === at)); }
    return { inbox, send };
  }
  const a = await connect('Visitor'), b = await connect('Boss');
  const worker = a.inbox.find(m => m.t === 'welcome').workers[0].id;
  await a.send(ping({ target: { type: 'worker', id: worker } })); await until(() => seen(b).length === 1);
  assert.deepEqual(seen(b)[0].target, { type: 'worker', id: worker });
  await b.send(ping({ kind: 'assist' })); await until(() => seen(a).length === 2);
  const html = await (await fetch(base)).text(); assert.match(html, /"pingAssets":false/);
  assert.equal((await fetch(base + '/ping-assets/sample.png')).status, 404);
  if (process.env.PING_EVIDENCE) writeFileSync(path.join(process.env.PING_EVIDENCE, 'visitor-transport.json'), JSON.stringify({ base, visitor: seen(a), other: seen(b), pingAssets: false, privateRoute: 404 }, null, 2));
});

test('private asset route is opt-in, read-only, authenticated or local, and rejects traversal and escaped symlinks', async t => {
  const previous = process.env.AGENT_OFFICE_PING_ASSETS;
  const dir = mkdtempSync(path.join(os.tmpdir(), 'office-ping-assets-'));
  t.after(() => { if (previous === undefined) delete process.env.AGENT_OFFICE_PING_ASSETS; else process.env.AGENT_OFFICE_PING_ASSETS = previous; rmSync(dir, { recursive: true, force: true }); });
  const assets = path.join(dir, 'assets'); mkdirSync(assets); writeFileSync(path.join(assets, 'sample.png'), 'PNG');
  writeFileSync(path.join(dir, 'secret.png'), 'SECRET'); symlinkSync(path.join(dir, 'secret.png'), path.join(assets, 'escape.png'));
  process.env.AGENT_OFFICE_PING_ASSETS = assets;
  assert.equal(featuresFromEnv({}).pingAssets, false); assert.equal(featuresFromEnv(process.env).pingAssets, true);
  const { loadConfig } = await import('../src/server/config.js'); const { startServer } = await import('../src/server/server.js');
  const net = await import('node:net'); const port = await new Promise<number>(resolve => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = (s.address() as import('node:net').AddressInfo).port; s.close(() => resolve(p)); }); });
  const publicDir = path.join(dir, 'public'); mkdirSync(publicDir); writeFileSync(path.join(publicDir, 'index.html'), '<head></head>');
  const cfg = loadConfig(['--home', path.join(dir, 'state'), '--host', '127.0.0.1', '--port', String(port), '--password', 'test-only']); cfg.source = 'native';
  const o = await startServer(cfg, { publicDir, features: { ...NO_FEATURES, pingAssets: true } }); t.after(() => o.shutdown());
  const base = `http://127.0.0.1:${port}`;
  assert.equal(await (await fetch(base + '/ping-assets/sample.png')).text(), 'PNG');
  assert.equal((await fetch(base + '/ping-assets/sample.png', { method: 'HEAD' })).status, 200);
  assert.equal((await fetch(base + '/ping-assets/sample.png', { method: 'POST' })).status, 405);
  for (const file of ['..%2fsecret.png', '%2fetc%2fpasswd.png', '..%5csecret.png', 'escape.png', 'omw.svg', 'sample.png%00']) {
    const r = await fetch(base + '/ping-assets/' + file); assert.equal(r.status, 404, file); assert.ok(!(await r.text()).includes('SECRET'));
  }
  const rawStatus = (url: string) => new Promise<number>((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port, path: url }, res => { res.resume(); res.on('end', () => resolve(res.statusCode!)); }); req.on('error', reject);
  });
  assert.equal(await rawStatus('/ping-assets/sub/../sample.png'), 404);
  assert.equal(await rawStatus('/ping-assets/%2e%2e/ping-assets/sample.png'), 404);
  assert.equal((await fetch(base + '/ping-assets/sample.png', { headers: { 'sec-fetch-site': 'cross-site' } })).status, 403);
  const login = await fetch(base + '/api/login', { method: 'POST', headers: { origin: base, 'content-type': 'application/json' }, body: JSON.stringify({ password: 'test-only' }) });
  const cookie = login.headers.get('set-cookie')!.split(';')[0];
  assert.equal((await fetch(base + '/ping-assets/sample.png', { headers: { cookie, 'x-forwarded-for': '203.0.113.1' } })).status, 200);
});
