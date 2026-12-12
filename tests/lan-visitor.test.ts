// Real-listener regression and security checks. No real office or employee pane is contacted.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import WebSocket from 'ws';
import { symlinkSync, appendFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { lanOffice } from './support/lan-visitor-office.js';
import { signedCookie } from './support/visitor-auth.js';
import { SignIns } from '../src/server/signins.js';
import { routes } from '../src/server/http/routes/index.js';
import { handlers } from '../src/server/ws/handlers/index.js';
import { LOFT } from '../src/shared/boss-loft.js';
import { BOSS_CORNER_SEATS } from '../src/shared/boss-corner.js';

const record = (data: object) => {
  if (process.env.LAN_VISITOR_EVIDENCE) appendFileSync(process.env.LAN_VISITOR_EVIDENCE, JSON.stringify({ at: new Date().toISOString(), ...data }) + '\n');
};
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
async function until(fn: () => boolean, timeout = 3000) {
  const end = Date.now() + timeout;
  while (!fn() && Date.now() < end) await wait(10);
  assert.ok(fn(), 'expected real server response');
}
const request = (port: number, p: string, headers = {}, method = 'GET') => new Promise<{ status: number; body: string; cookie: string }>((resolve, reject) => {
  const req = http.request({ hostname: '127.0.0.1', port, path: p, method, headers }, res => {
    let body = ''; res.on('data', b => { body += b; });
    res.on('end', () => {
      const { cookie: _cookie, ...publicHeaders } = headers as Record<string, string>;
      record({ http: `http://127.0.0.1:${port}${p}`, method, headers: publicHeaders, status: res.statusCode, body });
      resolve({ status: res.statusCode!, body, cookie: res.headers['set-cookie']?.[0].split(';')[0] ?? '' });
    });
  });
  req.on('error', reject); req.end();
});
async function socket(t: any, port: number, cookie = '', query = '', headers = {}) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?name=访客${query}`, { origin: `http://127.0.0.1:${port}`, headers: { cookie, ...headers } });
  const inbox: any[] = [];
  ws.on('message', raw => { const m = JSON.parse(raw.toString()); inbox.push(m); record({ socket: port, direction: 'server', msg: m }); });
  t.after(() => ws.terminate());
  await until(() => inbox.some(m => m.t === 'welcome'));
  const send = async (msg: object) => {
    const at = Math.random(); record({ socket: port, direction: 'client', msg });
    ws.send(JSON.stringify(msg)); ws.send(JSON.stringify({ t: 'ping', at }));
    await until(() => inbox.some(m => m.t === 'pong' && m.at === at));
  };
  return { ws, inbox, send, welcome: inbox.find(m => m.t === 'welcome') };
}

test('cookie-free local observer owns loft and terminals, while the LAN door stays visitor-only', async t => {
  const office = await lanOffice(); t.after(office.cleanup);
  const boss = await socket(t, office.port, '', '&floor=herdr-all&x=13&y=3&z=11');
  assert.equal(boss.welcome.me.visitor, false);
  assert.equal(boss.welcome.me.canGrantTerminals, true);
  assert.equal(boss.welcome.peers.find((p: any) => p.id === boss.welcome.you).y, 3);
  const guest = await socket(t, office.lanPort, '', '&localObserver=true&signedIn=true&admin=true');
  assert.deepEqual(guest.welcome.me, { admin: false, visitor: true, canGrantTerminals: false });
  const at = { x: LOFT.minX + 1, y: LOFT.y, z: LOFT.minZ + 1, rotY: 0, moving: true };
  await boss.send({ t: 'move', ...at });
  await until(() => guest.inbox.some(m => m.t === 'peer.move' && m.id === boss.welcome.you && m.y === LOFT.y));
  assert.ok(!boss.inbox.some(m => m.t === 'visitor.blocked' || m.t === 'guard.escort'));
  await guest.send({ t: 'move', ...at });
  assert.ok(guest.inbox.some(m => m.t === 'visitor.blocked'));
  const project = office.floors().find(f => f.id.startsWith('herdr-project-'))!;
  const worker = office.herdr.workers(project).find(w => !w.mainPane)!;
  await boss.send({ t: 'floor.go', floor: project.id });
  await boss.send({ t: 'worker.attach', workerId: worker.id });
  await until(() => boss.inbox.some(m => m.t === 'term.snapshot' && m.data.includes('PRIVATE_TERMINAL_TEXT')));
  await boss.send({ t: 'live.open', workerId: worker.id });
  await until(() => boss.inbox.some(m => m.t === 'live.frame' && m.data.includes('PRIVATE_GRANTED_TERMINAL')));
  await guest.send({ t: 'floor.go', floor: project.id });
  await guest.send({ t: 'live.open', workerId: worker.id });
  assert.ok(!guest.inbox.some(m => m.t === 'live.frame'));
  await boss.send({ t: 'visitor.grant', visitor: guest.welcome.you, terminals: true });
  await guest.send({ t: 'live.open', workerId: worker.id });
  office.repaint();
  await until(() => guest.inbox.some(m => m.t === 'live.frame' && m.data.includes('PRIVATE_GRANTED_TERMINAL')));
});

test('cookie-free local HTTP can read terminals, but LAN and forged observer requests cannot', async t => {
  const office = await lanOffice(); t.after(office.cleanup);
  const origin = `http://127.0.0.1:${office.port}`;
  const me = await request(office.port, '/api/whoami', { origin });
  assert.equal(me.status, 200);
  assert.deepEqual(JSON.parse(me.body).me, { admin: false, visitor: false, canGrantTerminals: true });
  const localhost = await request(office.port, '/api/whoami', { host: `localhost:${office.port}`, origin: `http://localhost:${office.port}` });
  assert.deepEqual(JSON.parse(localhost.body).me, JSON.parse(me.body).me);
  // The main conversation's pane, on 其他 with the other panes that have no agent name.
  const search = '/api/search?floor=herdr-other&q=PRIVATE';
  const terminal = await request(office.port, search, { origin });
  assert.equal(terminal.status, 200);
  assert.match(terminal.body, /PRIVATE_TERMINAL_TEXT/);
  // There is no HTTP terminal reader in this revision; GET reaches the upload route's method check.
  assert.equal((await request(office.port, '/api/term/drop', { origin })).status, 405);
  assert.equal((await request(office.port, '/api/term/drop', { origin }, 'POST')).status, 403, 'observer uploads remain forbidden');
  const guestMe = await request(office.lanPort, '/api/whoami', { origin });
  assert.deepEqual(JSON.parse(guestMe.body).me, { admin: false, visitor: true, canGrantTerminals: false });
  for (const p of [search, '/api/term/drop']) {
    assert.equal((await request(office.lanPort, p, { origin })).status, 403, 'the same cookie-free request stays visitor-only on LAN');
    assert.equal((await request(office.lanPort, p, { origin, host: `127.0.0.1:${office.port}`, 'x-forwarded-for': '127.0.0.1' })).status, 403);
    for (const headers of [{ origin: 'http://foreign.example' }, { host: 'foreign.example' }, { origin, 'x-forwarded-for': '127.0.0.1' }, { origin, forwarded: 'for=127.0.0.1' }, { origin, 'sec-fetch-site': 'cross-site' }]) {
      assert.equal((await request(office.port, p, headers)).status, 403);
    }
  }
  for (const headers of [{ origin: 'http://foreign.example' }, { host: 'foreign.example' }, { 'x-forwarded-for': '127.0.0.1' }, { forwarded: 'for=127.0.0.1' }, { 'sec-fetch-site': 'cross-site' }]) {
    const ws = new WebSocket(`ws://127.0.0.1:${office.port}/ws?localObserver=true&signedIn=true`, { origin: 'origin' in headers ? headers.origin : origin, headers });
    t.after(() => ws.terminate());
    ws.on('error', () => {});
    const status = await new Promise<number>((resolve, reject) => {
      ws.once('unexpected-response', (_req, res) => { res.resume(); ws.terminate(); resolve(res.statusCode!); });
      ws.once('open', () => reject(new Error('forged observer must not connect')));
      ws.once('error', reject);
    });
    assert.equal(status, 401);
    record({ socket: office.port, headers, status, milestone: 'forged observer rejected' });
  }
});

test('LAN listener forces visitor identity, closes private entrances and shares the real office', async t => {
  t.mock.method(SignIns.prototype, 'look', async () => {});
  const office = await lanOffice(); t.after(office.cleanup);
  assert.ok(office.lanVisitor, 'a second listener must open on the same real office');
  assert.equal((office.server.address() as any).address, '127.0.0.1', 'the original observer stays loopback-only');
  const mainBase = `http://127.0.0.1:${office.port}`;
  const signed = await signedCookie(mainBase, office);
  const boss = await socket(t, office.port, signed);
  assert.equal(boss.welcome.me.canGrantTerminals, true);
  const mainAnon = await socket(t, office.port);
  assert.equal(mainAnon.welcome.floor, 'herdr-all', 'local anonymous observation still opens');
  assert.ok(mainAnon.welcome.floors.some((f: any) => f.dir.startsWith(office.home)), 'local page retains its own project data');
  const project = office.floors().find(f => f.id.startsWith('herdr-project-'))!;
  const fixtureWorker = office.herdr.workers(project).find(w => !w.mainPane)!;

  const forgedHeaders = { host: `127.0.0.1:${office.port}`, origin: mainBase, 'x-forwarded-for': '127.0.0.1', forwarded: 'for=127.0.0.1;host=localhost', cookie: signed };
  for (const p of ['/', '/api/whoami']) {
    const reply = await request(office.lanPort, p, forgedHeaders);
    assert.equal(reply.status, 200);
    if (p.includes('whoami')) assert.deepEqual(JSON.parse(reply.body).me, { admin: false, visitor: true, canGrantTerminals: false });
    else assert.ok(!reply.body.includes('"bossOffice":true'));
  }
  const door = await request(office.lanPort, '/');
  const rejected = new WebSocket(`ws://127.0.0.1:${office.lanPort}/ws`, { origin: mainBase, headers: { host: `127.0.0.1:${office.port}`, cookie: signed } });
  const refused = await new Promise<number>(resolve => {
    rejected.once('unexpected-response', (_req, res) => { res.resume(); rejected.terminate(); resolve(res.statusCode!); });
    rejected.on('error', () => {});
  });
  assert.equal(refused, 403, 'the LAN socket cannot borrow the main listener Host/Origin');
  const guest = await socket(t, office.lanPort, `${signed}; ${door.cookie}`, '&admin=true&signedIn=true&floor=roof&x=13&y=3&z=11', { 'x-forwarded-for': '127.0.0.1' });
  assert.deepEqual(guest.welcome.me, { admin: false, visitor: true, canGrantTerminals: false });
  assert.equal(guest.welcome.floor, 'herdr-all', 'the LAN entrance always starts in the lobby');
  assert.deepEqual(guest.welcome.ice, []);
  assert.deepEqual(guest.welcome.chat, [], 'private past chat is not sent at the public entrance');
  assert.ok(!JSON.stringify(guest.welcome).includes('PRIVATE_'));
  assert.ok(!JSON.stringify(guest.welcome).includes(office.home));
  assert.ok(!guest.welcome.workers.some((w: any) => w.mainPane || w.name === '主对话'));
  assert.ok(guest.welcome.floors.every((f: any) => f.dir === ''));
  await office.privateUpdate();
  await wait(200);
  assert.ok(!JSON.stringify(guest.inbox).includes('PRIVATE_UPDATED_TITLE'), 'async worker updates also remove private fields');

  // Every existing office route is denied, including routes not under /api/ and new registrations.
  const paths = new Set<string>(['/api/docs/file', '/api/docs/picture', '/api/term/drop', '/api/changes/file', '/hooks/claude', '/office/queue', '/office/workers', '/future/private',
    '/index.html.gz', '/index.html.br', '/login.html.gz', '/assets/original-fixture.png', '/signals/original/clip.mp4', '/assets/private.map', '/favicon.svg/../private', '/assets/%2e%2e/login.html']);
  const publicPaths = new Set(['/', '/index.html', '/api/whoami', '/api/health', '/favicon.svg']);
  for (const r of routes) for (const p of (r.prefix !== undefined ? [r.prefix + 'probe'] : typeof r.path === 'string' ? [r.path] : r.path)) {
    if (!publicPaths.has(p) && !p.startsWith('/assets/')) paths.add(p);
  }
  for (const p of paths) for (const method of ['GET', 'HEAD', 'POST']) {
    const reply = await request(office.lanPort, p, forgedHeaders, method);
    const sleep = method === 'POST' && p === '/api/pets/buli/chat';
    record({ http: p, method, status: reply.status, expected: sleep ? 200 : 403 });
    assert.equal(reply.status, sleep ? 200 : 403, `${method} ${p}`);
    if (sleep) assert.deepEqual(JSON.parse(reply.body), { reply: '呼……呼……（不理翻了个身，没理你）', asleep: true });
    assert.ok(!reply.body.includes('PRIVATE_'));
  }
  assert.equal((await request(office.lanPort, '/assets/index-fixture.js')).status, 200);
  assert.equal((await request(office.lanPort, '/signals/custom/wave.svg')).status, 200, 'our own signals can load');
  symlinkSync(path.join(office.home, 'PRIVATE_TASK.md'), path.join(office.publicDir, 'assets', 'escaped.js'));
  assert.equal((await request(office.lanPort, '/assets/escaped.js')).status, 404, 'a bundle symlink cannot expose outside files');

  const play = new Set(['ping', 'move', 'profile', 'doing', 'floor.go', 'act', 'sit', 'emote', 'chat', 'toss', 'gong', 'horn', 'ball.take', 'ball.throw', 'car.enter', 'car.leave', 'car.drive', 'car.honk', 'worker.detach', 'live.close', 'worker.attach', 'live.open', 'live.watch', 'live.scroll', 'desk.card', 'reception.ring', 'reception.sign']);
  const callsBefore = office.calls.length;
  for (const type of Object.keys(handlers)) if (!play.has(type)) await guest.send({ t: type, workerId: fixtureWorker.id, text: 'BLOCKED', data: 'BLOCKED', prompt: 'BLOCKED', visitor: guest.welcome.you, terminals: true, admin: true, url: 'http://127.0.0.1/' });
  assert.equal(office.calls.length, callsBefore, 'private WS messages never reach Herdr');
  assert.ok(!guest.inbox.some(m => ['owl', 'queue', 'accounts', 'usage', 'services', 'mailbox.result', 'desk.tasks', 'signins'].includes(m.t)));
  await guest.send({ t: 'move', x: 1, y: 0, z: 1, rotY: 0, moving: true });
  await until(() => boss.inbox.some(m => m.t === 'peer.move' && m.id === guest.welcome.you && m.x === 1));
  await guest.send({ t: 'chat', text: '你好，我从访客入口进来了' });
  await until(() => boss.inbox.some(m => m.t === 'chat' && m.text === '你好，我从访客入口进来了'));
  await boss.send({ t: 'chat', text: '欢迎来办公室' });
  await until(() => guest.inbox.some(m => m.t === 'chat' && m.text === '欢迎来办公室'));
  await guest.send({ t: 'emote', emote: 'wave' });
  await until(() => boss.inbox.some(m => m.t === 'peer.emote' && m.emote === 'wave'));
  await guest.send({ t: 'move', x: LOFT.minX + 1, y: LOFT.y, z: LOFT.minZ + 1, rotY: 0, moving: true });
  assert.ok(guest.inbox.some(m => m.t === 'visitor.blocked'));

  await guest.send({ t: 'floor.go', floor: project.id });
  const projectView = guest.inbox.findLast(m => m.t === 'floor.enter');
  assert.ok(projectView.workers.length > 0, 'employees remain visible on their project floor');
  assert.ok(!JSON.stringify(projectView).includes('PRIVATE_'));
  assert.ok(!JSON.stringify(projectView).includes(office.home));
  const worker = projectView.workers[0].id;
  const beforeRead = office.calls.length;
  for (const type of ['worker.attach', 'desk.card', 'live.open', 'live.watch', 'live.scroll']) await guest.send({ t: type, workerId: worker, workerIds: [worker] });
  assert.equal(office.calls.length, beforeRead, 'ungranted terminal attempts never read a pane');
  assert.ok(!guest.inbox.some(m => ['live.frame', 'term.snapshot', 'screen', 'desk.card'].includes(m.t)));
  await until(() => guest.inbox.some(m => m.t === 'guard.escort' && m.phase === 'done'), 8000);
  assert.equal(guest.ws.readyState, WebSocket.OPEN);
  assert.equal(guest.inbox.findLast(m => m.t === 'floor.enter').floor, 'herdr-all');

  await boss.send({ t: 'visitor.grant', visitor: guest.welcome.you, terminals: true });
  await guest.send({ t: 'floor.go', floor: project.id });
  await guest.send({ t: 'live.open', workerId: worker });
  await until(() => guest.inbox.some(m => m.t === 'live.frame' && m.data.includes('PRIVATE_GRANTED_TERMINAL')));
  const beforeWrite = office.calls.length;
  for (const type of ['live.input', 'live.image', 'term.input', 'term.resize', 'desk.reply', 'desk.jump', 'worker.prompt', 'station.prompt']) await guest.send({ t: type, workerId: worker, data: 'NO_WRITE', text: 'NO_WRITE', prompt: 'NO_WRITE' });
  // The main conversation sits on 其他 (the lobby seats nobody), and stays private there, grant or not.
  const mainWorker = office.herdr.workers(office.floors().find(f => f.id === 'herdr-other')).find(w => w.mainPane)!;
  assert.ok(mainWorker, 'fixture has a private main conversation');
  await guest.send({ t: 'floor.go', floor: 'herdr-other' });
  assert.ok(!guest.inbox.findLast(m => m.t === 'floor.enter').workers.some((w: any) => w.id === mainWorker.id || w.mainPane), 'its own floor does not show it to a guest');
  const mark = guest.inbox.length;
  await guest.send({ t: 'live.open', workerId: mainWorker.id });
  await guest.send({ t: 'worker.attach', workerId: mainWorker.id });
  await guest.send({ t: 'live.watch', workerIds: [mainWorker.id] });
  await guest.send({ t: 'desk.card', workerId: worker });
  assert.equal(office.calls.length, beforeWrite, 'grant never opens writing, cards or the main conversation');
  assert.ok(!guest.inbox.slice(mark).some(m => ['desk.card', 'term.snapshot', 'screen', 'live.frame'].includes(m.t)));
  await guest.send({ t: 'floor.go', floor: project.id });
  for (const p of ['/staff/doc', '/meetings/doc', '/boardbots', '/api/docs/file', '/api/search', '/api/services']) assert.equal((await request(office.lanPort, p, { cookie: `${signed}; ${door.cookie}` })).status, 403, 'grant never opens private HTTP');
  await boss.send({ t: 'visitor.grant', visitor: guest.welcome.you, terminals: false });
  const revoked = guest.inbox.length;
  office.repaint(); await wait(100);
  assert.ok(!guest.inbox.slice(revoked).some(m => m.t === 'live.frame'), 'revoke also stops async terminal frames');
  record({ milestone: 'mutual movement/chat, loft denial, escort without disconnect, grant read-only, private paths still closed' });
});


test("a LAN visitor sitting down in the lobby's boss corner is seen sitting there on the owner's page", async t => {
  const office = await lanOffice(); t.after(office.cleanup);
  const boss = await socket(t, office.port);
  const guest = await socket(t, office.lanPort);
  assert.equal(guest.welcome.me.visitor, true);
  assert.equal(guest.welcome.floor, 'herdr-all');
  // The armchair and both chess chairs: whoever sits down there, everyone on the floor sees it.
  for (const { id } of BOSS_CORNER_SEATS) {
    const seat = `${id}:0`;
    const sat = () => boss.inbox.some(m => m.t === 'peer.update' && m.peer.id === guest.welcome.you && m.peer.seat === seat);
    await guest.send({ t: 'sit', seat });
    await until(sat, 2000).catch(() => {});
    assert.ok(sat(), `the owner's page never saw the visitor sit on ${seat}`);
  }
});

test('LAN serves only the generic guard and keeps legacy personal models private', async t => {
  const office = await lanOffice(undefined, { guardPersonal: true, counselor: true, counselorName: 'Private Name' });
  t.after(office.cleanup);
  const local = await request(office.port, '/');
  const guest = await request(office.lanPort, '/');
  assert.match(local.body, /"guardPersonal":true/);
  assert.match(guest.body, /"guardPersonal":false/);
  assert.match(guest.body, /"counselor":false/);
  assert.ok(!guest.body.includes('Private Name'));
  const asset = 'guard-generic-fixture.glb';
  writeFileSync(path.join(office.publicDir, 'assets', asset), 'model-generic');
  const response = await request(office.lanPort, `/assets/${asset}`);
  assert.equal(response.status, 200);
  assert.equal(response.body, 'model-generic');
  for (const file of ['guard-personal-fixture.glb', 'guard-photo-fixture.glb', 'guard-personal-fixture.png', 'guard-personal-fixture.glb.gz']) {
    writeFileSync(path.join(office.publicDir, 'assets', file), 'must stay private');
    assert.equal((await request(office.lanPort, `/assets/${file}`)).status, 403);
  }
});
