import { NO_FEATURES } from '../src/shared/features.js';
import { execFileSync } from 'node:child_process';
import { SignIns } from '../src/server/signins.js';
// Regression/security checks through real HTTP and WebSocket entrances; the employee panes are fixtures.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, appendFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import WebSocket from 'ws';
import { startVisitorServer } from '../src/server/visitor/server.js';
import { startServer } from '../src/server/server.js';
import { loadConfig } from '../src/server/config.js';
import { LOFT, STAIRS } from '../src/shared/boss-loft.js';
import { ELEVATOR, ELEVATOR_FRONT } from '../src/shared/layout.js';
import { ESCORT_MS } from '../src/shared/visitor-rules.js';
import { signedCookie } from './support/visitor-auth.js';

const evidence = (event: object) => {
  if (process.env.VISITOR_RULES_EVIDENCE) appendFileSync(process.env.VISITOR_RULES_EVIDENCE, JSON.stringify({ at: new Date().toISOString(), ...event }) + '\n');
};
const delay = (ms: number) => new Promise(r => setTimeout(r, ms));
async function until(fn: () => boolean, timeout = 3000) {
  const end = Date.now() + timeout;
  while (!fn() && Date.now() < end) await delay(10);
  assert.ok(fn(), 'expected server response');
}
const freePort = () => new Promise<number>(resolve => {
  const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const port = (s.address() as net.AddressInfo).port; s.close(() => resolve(port)); });
});
async function socket(t: any, base: string, cookie = '', query = '') {
  const ws = new WebSocket(base.replace('http', 'ws') + '/ws?name=Guest' + query, { origin: base, headers: { cookie } });
  const inbox: any[] = []; ws.on('message', raw => { const msg = JSON.parse(raw.toString()); inbox.push(msg); evidence({ socket: base, direction: 'server', msg }); });
  t.after(() => ws.terminate());
  await until(() => inbox.some(m => m.t === 'welcome'));
  const id = inbox.find(m => m.t === 'welcome').you;
  const send = async (msg: object) => {
    evidence({ socket: base, direction: 'client', msg });
    const at = Math.random(); ws.send(JSON.stringify(msg)); ws.send(JSON.stringify({ t: 'ping', at }));
    await until(() => inbox.some(m => m.t === 'pong' && m.at === at));
  };
  return { ws, inbox, id, send };
}

for (const mode of ['demo', 'real'] as const) test(`${mode}: forged requests cannot read terminals; escort keeps the socket and returns to the lobby`, async t => {
  t.mock.method(SignIns.prototype, 'look', async () => {});
  const home = mkdtempSync(path.join(os.tmpdir(), 'office-rules-'));

  const publicDir = path.join(home, 'public'); mkdirSync(publicDir);
  writeFileSync(path.join(publicDir, 'index.html'), '<html><head></head><body>office</body></html>');
  const repo = path.join(home, 'repo'); mkdirSync(repo);
  execFileSync('git', ['init', '-q', repo]);
  writeFileSync(path.join(repo, 'README.md'), '# PRIVATE BOOKSHELF\n');
  writeFileSync(path.join(repo, 'pic.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j9S8AAAAASUVORK5CYII=', 'base64'));
  const tasks = path.join(home, 'handoffs'); mkdirSync(tasks);
  const taskdir = path.join(tasks, '示例任务'); mkdirSync(taskdir);
  const taskfile = path.join(taskdir, '任务书.md'); writeFileSync(taskfile, '# PRIVATE TASK\n');
  const book = path.join(home, 'book.json'); writeFileSync(book, JSON.stringify({ main: { name: 'main', pane_id: 'w1:p1', taskfile } }));
  const cfg = loadConfig(['--home', path.join(home, 'state'), '--port', String(await freePort()), '--password', 'fixture-only']); cfg.source = 'herdr';
  const lanPort = await freePort();
  const calls: string[][] = [];
  let repaint = () => {};
  const office = mode === 'demo' ? await startVisitorServer({ port: await freePort(), publicDir }) : await startServer(cfg, { publicDir, lanVisitor: { port: lanPort }, features: { ...NO_FEATURES, king: 'Office Boss' }, herdr: {
    namer: null, details: { book, roots: [tasks], session: async () => undefined }, pollMs: 100000, eventsFile: path.join(home, 'none'), projectsFile: path.join(home, 'none.toml'),
    run: async args => {
      calls.push(args);
      if (args[0] === 'agent') return JSON.stringify({ result: { agents: [{ pane_id: 'w1:p1', workspace_id: 'w1', agent: 'codex', agent_status: 'working' }, { name: 'dev', pane_id: 'w1:p2', workspace_id: 'w1', cwd: repo }] } });
      if (args[0] === 'workspace') return JSON.stringify({ result: { workspaces: [{ workspace_id: 'w1', label: 'fixture' }] } });
      if (args[0] === 'pane' && args[1] === 'read') return 'PRIVATE TERMINAL needle';
      return '';
    },
    act: async args => { calls.push(args); return { ok: true, out: '' }; },
    observe: (_pane, frame) => { repaint = () => frame({ data: 'PRIVATE LIVE', cols: 80, rows: 24, full: true }); queueMicrotask(repaint); return () => {}; },
  } });
  t.after(async () => { office.shutdown(); await delay(100); rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); });
  const port = mode === 'demo' ? (office as Awaited<ReturnType<typeof startVisitorServer>>).port : lanPort;
  const base = `http://127.0.0.1:${port}`;
  const mainBase = `http://127.0.0.1:${cfg.port}`;
  const page = await fetch(base); const cookie = page.headers.get('set-cookie')?.split(';')[0] ?? '';
  const v = await socket(t, base, cookie, '&floor=herdr-all&x=13&y=3&z=11');
  const welcome = v.inbox.find(m => m.t === 'welcome');
  assert.equal(welcome.me.admin, false, 'anonymous visitor is never presented as an administrator');
  assert.equal(welcome.me.visitor, true);
  assert.equal(welcome.me.canGrantTerminals, false);
  assert.equal(welcome.peers.find((p: any) => p.id === v.id).y, 0, 'forged reconnect location is safe');
  assert.ok(!v.inbox.some(m => m.t === 'screen' || m.t === 'live.frame'));
  assert.ok(welcome.workers.every((w: any) => !w.activity && !w.prompt && !w.task));
  const projectId = mode === 'real' ? (office as Awaited<ReturnType<typeof startServer>>).floors().find(f => f.def.name === 'repo')!.id : 'herdr-all';
  const worker = mode === 'real' ? (office as Awaited<ReturnType<typeof startServer>>).herdr.workers((office as Awaited<ReturnType<typeof startServer>>).floors().find(f => f.id === projectId)!)[0].id : welcome.workers[0].id;
  const witness = await socket(t, base);
  for (const at of [{ x: LOFT.minX + 1, y: LOFT.y, z: LOFT.minZ + 1 }, { x: STAIRS.toX - 1, y: 2.5, z: 12 }]) {
    const before = v.inbox.length;
    await v.send({ t: 'move', ...at, rotY: 0, moving: true });
    assert.ok(v.inbox.slice(before).some(m => m.t === 'visitor.blocked'));
  }
  await v.send({ t: 'floor.go', floor: mode === 'demo' ? 'herdr-project-sample-shop' : projectId });
  const readsBefore = calls.filter(a => a[0] === 'pane').length;
  for (const type of ['desk.card', 'worker.attach', 'live.open', 'live.watch', 'live.scroll']) await v.send({ t: type, workerId: worker, workerIds: [worker], lines: -5 });
  await until(() => v.inbox.some(m => m.t === 'guard.escort' && m.phase === 'start'));
  await v.send({ t: 'visitor.grant', visitor: v.id, terminals: true });
  await v.send({ t: 'move', x: 1, y: 0, z: 1, rotY: 1, moving: true });
  await v.send({ t: 'floor.go', floor: 'roof' });
  const requests = ['/api/search?floor=herdr-all&q=needle', `/api/docs?floor=${projectId}`, `/api/docs/file?floor=${projectId}&path=README.md`, `/api/docs/picture?floor=${projectId}&path=pic.png`, `/staff/doc?w=${worker}&k=task&t=anything`];
  for (const route of requests) {
    const reply = await fetch(base + route, { headers: { cookie } });
    evidence({ http: route, status: reply.status, expected: 403 });
    assert.equal(reply.status, 403, route);
    assert.ok(!(await reply.text()).includes('PRIVATE'));
  }
  assert.equal(v.inbox.filter(m => m.t === 'guard.escort' && m.phase === 'start').length, 1, 'repeated requests only start one escort');
  assert.ok(!v.inbox.some(m => ['desk.card', 'term.snapshot', 'term.data', 'live.frame', 'screen'].includes(m.t)));
  assert.equal(calls.filter(a => a[0] === 'pane').length, readsBefore, 'blocked requests do not read employee panes');
  await until(() => v.inbox.some(m => m.t === 'guard.escort' && m.phase === 'done'), ESCORT_MS + 1500);
  const arrived = v.inbox.findLast(m => m.t === 'floor.enter');
  assert.equal(arrived.floor, 'herdr-all');
  const peer = arrived.peers.find((p: any) => p.id === v.id);
  assert.deepEqual([peer.x, peer.y, peer.z], [ELEVATOR.x, 0, ELEVATOR_FRONT + 0.6]);
  assert.equal(v.ws.readyState, WebSocket.OPEN);
  await until(() => v.inbox.some(m => m.t === 'toast' && m.key === 'Security asked you to go to the lobby'));
  assert.ok(v.inbox.some(m => m.t === 'toast' && m.key === 'Security asked you to go to the lobby'));
  assert.ok(!witness.inbox.some(m => m.t === 'toast' && m.key === 'Security asked you to go to the lobby'));
  await v.send({ t: 'ping', at: 123 });
  await v.send({ t: 'desk.card', workerId: worker });
  assert.equal(v.inbox.filter(m => m.t === 'guard.escort' && m.phase === 'start').length, 1, 'cooldown also applies after arrival');

  if (mode === 'real') {
    const real = office as Awaited<ReturnType<typeof startServer>>;
    const boss = await socket(t, mainBase, await signedCookie(mainBase, real));
    // An ordinary logged-in member cannot grant, even with a forged admin field.
    const invite = real.accounts.invite('fixture', 'member', 'Member'); assert.notEqual(typeof invite, 'string');
    await real.accounts.join((invite as any).token, 'Member', 'fixture-password');
    const login = await fetch(mainBase + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Member', password: 'fixture-password' }) });
    assert.equal(login.status, 200);
    const member = await socket(t, mainBase, login.headers.get('set-cookie')!.split(';')[0]);
    await member.send({ t: 'visitor.grant', visitor: v.id, terminals: true, admin: true });
    await v.send({ t: 'floor.go', floor: projectId });
    await v.send({ t: 'live.open', workerId: worker });
    assert.ok(!v.inbox.some(m => m.t === 'live.frame'), 'ordinary member cannot grant terminal reading');
    assert.equal((await fetch(base + requests[0], { headers: { cookie } })).status, 403);
    for (const person of [boss, member]) {
      const mark = person.inbox.length;
      await person.send({ t: 'move', x: 13, y: 3, z: 11, rotY: 0, moving: true });
      assert.ok(!person.inbox.slice(mark).some(m => m.t === 'visitor.blocked'));
    }
    await boss.send({ t: 'visitor.grant', visitor: v.id, terminals: true });
    await v.send({ t: 'floor.go', floor: projectId });
    await v.send({ t: 'live.open', workerId: worker });
    await until(() => v.inbox.some(m => m.t === 'live.frame'));
    evidence({ milestone: 'boss granted read-only terminal access', visitor: v.id });
    // LAN grants open ordinary employee WS frames only; private HTTP and cards stay closed.
    for (const route of requests) assert.equal((await fetch(base + route, { headers: { cookie } })).status, 403);
    await v.send({ t: 'desk.card', workerId: worker });
    await v.send({ t: 'worker.attach', workerId: worker });
    await until(() => v.inbox.some(m => m.t === 'term.snapshot'));
    assert.ok(!v.inbox.some(m => m.t === 'desk.card'));
    const beforeInput = calls.length;
    for (const type of ['live.input', 'term.input', 'desk.reply', 'live.image', 'worker.prompt']) await v.send({ t: type, workerId: worker, data: 'touch forbidden', text: 'forbidden', prompt: 'forbidden' });
    assert.equal(calls.length, beforeInput, 'granted visitor input never reaches Herdr');
    evidence({ milestone: 'all visitor writes refused', callsBefore: beforeInput, callsAfter: calls.length });
    assert.equal((await fetch(base + '/api/term/drop?floor=herdr-all', { method: 'POST', headers: { cookie }, body: 'forbidden' })).status, 403);
    const revokedAt = v.inbox.length;
    await boss.send({ t: 'visitor.grant', visitor: v.id, terminals: false });
    repaint(); await delay(250);
    assert.ok(!v.inbox.slice(revokedAt).some(m => ['live.frame', 'term.data', 'screen', 'term.snapshot', 'desk.card'].includes(m.t)), 'revocation also filters asynchronous output');
    assert.equal((await fetch(base + requests[0], { headers: { cookie } })).status, 403);
    for (const [name, role] of [['Office Boss', 'member'], ['Administrator', 'admin']] as const) {
      const invitation = real.accounts.invite('fixture', role, name); assert.notEqual(typeof invitation, 'string');
      await real.accounts.join((invitation as any).token, name, 'fixture-password');
      const login = await fetch(mainBase + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, password: 'fixture-password' }) });
      assert.equal(login.status, 200);
      const authority = await socket(t, mainBase, login.headers.get('set-cookie')!.split(';')[0]);
      await authority.send({ t: 'visitor.grant', visitor: v.id, terminals: true });
      const mark = v.inbox.length;
      await v.send({ t: 'live.open', workerId: worker });
      repaint();
      await until(() => v.inbox.slice(mark).some(m => m.t === 'live.frame'));
      assert.equal((await fetch(base + requests[0], { headers: { cookie } })).status, 403);
      await authority.send({ t: 'visitor.grant', visitor: v.id, terminals: false });
      evidence({ milestone: 'authority verified', role, name });
    }
    // Guessing a connection id instead of possessing its cookie never gives HTTP access.
    assert.equal((await fetch(base + requests[0] + '&visitor=' + v.id)).status, 403);
  }
});
