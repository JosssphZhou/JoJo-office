import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { loadConfig } from '../src/server/config.js';
import { startServer } from '../src/server/server.js';
import { featuresFromEnv } from '../src/shared/features.js';
const freePort = () => new Promise<number>(resolve => {
  const s = net.createServer(); s.listen(0, '127.0.0.1', () => {
    const port = (s.address() as net.AddressInfo).port; s.close(() => resolve(port));
  });
});
test('boss herdr is absent by default and its enabled local observer status is a real route', async t => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'office-boss-herdr-'));
  t.after(() => rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  const cfg = loadConfig(['--home', home, '--password', 'fixture', '--port', String(await freePort())]);
  cfg.source = 'herdr';
  const make = (on: boolean) => startServer(cfg, { publicDir: home, features: featuresFromEnv(on ? { AGENT_OFFICE_BOSS_HERDR: '1' } : {}), herdr: {
    namer: null, pollMs: 100_000, eventsFile: path.join(home, 'events.jsonl'),
    run: async args => JSON.stringify({ result: args[0] === 'agent' ? { agents: [] } : { workspaces: [] } }),
  } });
  let office = await make(false);
  const base = `http://127.0.0.1:${cfg.port}`;
  assert.equal((await fetch(base + '/boss/herdr/status')).status, 404);
  const offSocket = new WebSocket(base.replace('http', 'ws') + '/ws', { origin: base });
  const disabled: any[] = []; offSocket.on('message', raw => disabled.push(JSON.parse(raw.toString())));
  await new Promise<void>((resolve, reject) => { offSocket.once('open', resolve); offSocket.once('error', reject); });
  offSocket.send(JSON.stringify({ t: 'live.visible', workerId: 'boss-herdr', visible: true }));
  offSocket.send(JSON.stringify({ t: 'live.resize', workerId: 'boss-herdr', cols: 80, rows: 24 }));
  offSocket.send(JSON.stringify({ t: 'ping', at: 123 }));
  await until(() => disabled.some(m => m.t === 'pong' && m.at === 123));
  assert.equal(disabled.some(m => m.t.startsWith('live.') || m.t === 'toast'), false);
  offSocket.terminate();
  office.shutdown(); await new Promise(r => setTimeout(r, 80));
  office = await make(true); t.after(() => office.shutdown());
  const response = await fetch(base + '/boss/herdr/status');
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, target: 'boss-herdr', running: false });
});

import WebSocket from 'ws';
import type { Pty, SpawnOpts } from '../src/server/ptys.js';
const pause = (ms: number) => new Promise(r => setTimeout(r, ms));
async function until(check: () => boolean) {
  const end = Date.now() + 2500;
  while (!check() && Date.now() < end) await pause(15);
  assert.ok(check(), 'expected terminal response');
}
test('one boss client persists while hidden, sends raw input only while visible, and mirrors the primary size', async t => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'office-boss-herdr-'));
  t.after(() => rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  const cfg = loadConfig(['--home', home, '--password', 'fixture', '--port', String(await freePort())]);
  cfg.source = 'herdr';
  const spawned: SpawnOpts[] = [], typed: string[] = [], resized: number[][] = [];
  let emit = (_data: string) => {}, exited = (_e: { exitCode: number }) => {}, killed = 0;
  let primary = { cols: 160, rows: 50 };
  const fakePty: Pty = { pid: 77, write: data => typed.push(data), resize: (cols, rows) => resized.push([cols, rows]),
    kill: () => { killed++; exited({ exitCode: 0 }); }, onData: cb => { emit = cb; }, onExit: cb => { exited = cb; } };
  const office = await startServer(cfg, { publicDir: home, features: featuresFromEnv({ AGENT_OFFICE_BOSS_HERDR: '1' }),
    bossHerdr: { env: { PATH: process.env.PATH, AGENT_OFFICE_BOSS_HERDR_SESSION: 'boss-herdr-test-fixture', HERDR_PANE_ID: 'real-pane', HERDR_SOCKET_PATH: '/real.sock' },
      primarySize: async () => primary, spawn: opts => { spawned.push(opts); return fakePty; } },
    herdr: { namer: null, pollMs: 100_000, eventsFile: path.join(home, 'events.jsonl'),
      run: async args => JSON.stringify({ result: args[0] === 'agent' ? { agents: [] } : { workspaces: [] } }) } });
  t.after(() => office.shutdown());
  const base = `http://127.0.0.1:${cfg.port}`;
  const connect = async () => {
    const ws = new WebSocket(base.replace('http', 'ws') + '/ws', { origin: base });
    t.after(() => ws.terminate());
    const inbox: any[] = []; ws.on('message', raw => inbox.push(JSON.parse(raw.toString())));
    await new Promise<void>((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject); });
    return { ws, inbox, send: (msg: object) => ws.send(JSON.stringify(msg)) };
  };
  const a = await connect(), b = await connect();
  a.send({ t: 'live.open', workerId: 'boss-herdr' });
  b.send({ t: 'live.open', workerId: 'boss-herdr' });
  await until(() => spawned.length > 0); await pause(50);
  assert.equal(spawned.length, 1);
  assert.deepEqual(spawned[0].args, ['--session', 'boss-herdr-test-fixture']);
  assert.equal(spawned[0].env.HERDR_PANE_ID, undefined);
  assert.equal(spawned[0].env.HERDR_SOCKET_PATH, undefined, 'test session cannot inherit live routing');
  assert.deepEqual([spawned[0].cols, spawned[0].rows], [160, 50]);
  assert.equal(a.inbox.some(m => m.t === 'live.frame'), false, 'do not advertise an empty startup screen as ready');
  a.send({ t: 'live.input', workerId: 'boss-herdr', data: 'too early' });
  await pause(80); assert.equal(typed.length, 0, 'wait for the full client to enter its terminal UI before accepting input');
  emit('\x1b[?1049h\x1b[?2004hVISIBLE');
  await until(() => a.inbox.some(m => m.t === 'live.frame' && m.data.includes('VISIBLE')));
  a.send({ t: 'live.input', workerId: 'boss-herdr', data: '\x1b\x02\x1b[200~中文\n粘贴\x1b[201~' });
  await until(() => typed.length > 0);
  assert.equal(typed[0], '\x1b\x02\x1b[200~中文\n粘贴\x1b[201~');
  a.send({ t: 'live.image', workerId: 'boss-herdr', seq: 0, last: true, mime: 'image/png', data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a6S0AAAAASUVORK5CYII=' });
  await until(() => a.inbox.some(m => m.t === 'live.imaged' && m.ok));
  assert.match(typed[1], /\x1b\[200~.*\/pasted-images\/.*\.png\x1b\[201~/);
  a.send({ t: 'live.input', workerId: 'boss-herdr', keys: ['ctrl+\\', 'ctrl+space', 'ctrl+shift+n', 'alt+backspace'] });
  await until(() => typed.length === 3);
  assert.equal(typed[2], '\x1c\0\x1b[110;6u\x1b\x7f');
  a.send({ t: 'live.scroll', workerId: 'boss-herdr', lines: -120 });
  await until(() => typed.length === 4);
  assert.equal(typed[3], '\x1b[<64;158;48M'.repeat(120), 'accept the shared view maximum wheel batch');
  a.send({ t: 'live.scroll', workerId: 'boss-herdr', lines: 201 });
  await pause(80); assert.equal(typed.length, 4, 'reject oversized wheel batches');
  a.send({ t: 'live.visible', workerId: 'boss-herdr', visible: false });
  b.send({ t: 'live.close' }); await pause(100);
  a.inbox.length = 0; b.inbox.length = 0;
  emit('HIDDEN'); a.send({ t: 'live.input', workerId: 'boss-herdr', data: 'no' }); await pause(300);
  assert.equal(a.inbox.filter(m => m.t === 'live.frame').length, 0);
  assert.equal(b.inbox.filter(m => m.t === 'live.frame').length, 0);
  assert.equal(typed.length, 4); assert.equal(killed, 0);
  a.send({ t: 'live.visible', workerId: 'boss-herdr', visible: true });
  await until(() => a.inbox.some(m => m.t === 'live.frame' && m.full && m.data.includes('HIDDEN')));
  a.send({ t: 'live.resize', workerId: 'boss-herdr', cols: 80, rows: 24 }); await pause(150);
  assert.equal(resized.length, 0, 'browser size must not change shared Herdr geometry');
  primary = { cols: 170, rows: 55 };
  a.send({ t: 'live.resize', workerId: 'boss-herdr', cols: 80, rows: 24 });
  await until(() => resized.length > 0); assert.deepEqual(resized[0], [170, 55]);
  assert.equal(spawned.length, 1);
  exited({ exitCode: 1 });
  await until(() => a.inbox.some(m => m.t === 'live.closed'));
  a.send({ t: 'live.open', workerId: 'boss-herdr' });
  await until(() => spawned.length === 2);
  office.shutdown(); assert.equal(killed, 1);
});

test('native guests cannot claim the boss name; only the signed boss on this machine can open the terminal', async t => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'office-boss-herdr-auth-'));
  t.after(() => rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  const cfg = loadConfig(['--home', home, '--password', 'fixture', '--port', String(await freePort())]); cfg.source = 'native';
  let starts = 0, typed = 0;
  const office = await startServer(cfg, { publicDir: home, features: featuresFromEnv({ AGENT_OFFICE_BOSS_HERDR: '1', AGENT_OFFICE_KING: '测试老板' }),
    bossHerdr: { env: {}, primarySize: async () => ({ cols: 160, rows: 50 }), spawn: () => { starts++; return {
      pid: 88, onData(cb) { cb('\x1b[?1049h'); }, onExit() {}, kill() {}, resize() {}, write() { typed++; },
    }; } } });
  t.after(() => office.shutdown());
  const base = `http://127.0.0.1:${cfg.port}`;
  assert.equal((await fetch(base + '/boss/herdr/status')).status, 401);
  const login = async (body: object) => {
    const res = await fetch(base + '/api/login', { method: 'POST', headers: { origin: base, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    assert.equal(res.status, 200); return res.headers.get('set-cookie')!.split(';')[0];
  };
  const guest = await login({ password: 'fixture' });
  assert.equal((await fetch(base + '/boss/herdr/status', { headers: { cookie: guest } })).status, 403);
  const makeAccount = async (name: string) => {
    const invite = office.accounts.invite('test', 'member', name); assert.notEqual(typeof invite, 'string');
    const result = await office.accounts.join((invite as { token: string }).token, name, 'test-only-password');
    assert.notEqual(typeof result, 'string'); return result as { id: string };
  };
  const member = await makeAccount('普通员工');
  const boss = await makeAccount('测试老板');
  const memberCookie = await login({ name: '普通员工', password: 'test-only-password' });
  const bossCookie = await login({ name: '测试老板', password: 'test-only-password' });
  assert.equal((await fetch(base + '/boss/herdr/status', { headers: { cookie: memberCookie } })).status, 403);
  assert.equal((await fetch(base + '/boss/herdr/status', { headers: { cookie: bossCookie } })).status, 200);
  assert.equal((await fetch(base + '/boss/herdr/status', { headers: { cookie: bossCookie, 'x-forwarded-for': '127.0.0.1' } })).status, 403);
  const connect = async (cookie: string, forwarded = false) => {
    const ws = new WebSocket(base.replace('http', 'ws') + '/ws?name=' + encodeURIComponent('测试老板'), { origin: base, headers: { cookie, ...(forwarded ? { forwarded: 'for=127.0.0.1' } : {}) } });
    t.after(() => ws.terminate()); const inbox: any[] = []; ws.on('message', raw => inbox.push(JSON.parse(raw.toString())));
    await new Promise<void>((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject); });
    ws.send(JSON.stringify({ t: 'live.open', workerId: 'boss-herdr' })); return { ws, inbox };
  };
  for (const cookie of [guest, memberCookie]) {
    const c = await connect(cookie); await until(() => c.inbox.some(m => m.t === 'live.closed')); assert.equal(starts, 0);
  }
  const forwarded = await connect(bossCookie, true); await until(() => forwarded.inbox.some(m => m.t === 'live.closed')); assert.equal(starts, 0);
  const allowed = await connect(bossCookie); await until(() => starts === 1);
  await until(() => allowed.inbox.some(m => m.t === 'live.frame'));
  allowed.ws.send(JSON.stringify({ t: 'live.input', workerId: 'boss-herdr', data: 'hello' })); await until(() => typed === 1);
  office.accounts.revoke(boss.id);
  allowed.ws.send(JSON.stringify({ t: 'live.input', workerId: 'boss-herdr', data: 'must not write' })); await pause(80);
  assert.equal(typed, 1, 'revoked session cannot keep typing');
  assert.ok(member.id);
});
