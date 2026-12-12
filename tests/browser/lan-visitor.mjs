// Same real office, two listeners; LAN-IP guest enters via the character form.
// Position helpers shorten travel only. Chat, movement, emotes and E use real UI inputs.
// node --import tsx tests/browser/lan-visitor.mjs <evidence directory>
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { lanOffice } from '../support/lan-visitor-office.ts';

const [out] = process.argv.slice(2);
assert.ok(out, 'give an evidence directory');
for (const k of Object.keys(process.env)) if (k.startsWith('HERDR_') || k.startsWith('AGENT_OFFICE_') || k === 'LINEAR_API_KEY') delete process.env[k];
const stub = await mkdtemp(path.join(os.tmpdir(), 'lan-visitor-bin-'));
await writeFile(path.join(stub, 'herdr'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
process.env.PATH = `${stub}:${process.env.PATH}`;
const ip = Object.entries(os.networkInterfaces()).filter(([name]) => /^en\d+$/.test(name))
  .flatMap(([, rows]) => rows ?? []).find(a => a.family === 'IPv4' && !a.internal && /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address))?.address;
assert.ok(ip, 'a real LAN IP is required, never substitute loopback');
await mkdir(out, { recursive: true });
const office = await lanOffice(path.resolve('dist/public'));
const base = `http://127.0.0.1:${office.port}`;
const lan = `http://${ip}:${office.lanPort}`;
const browsers = [], steps = [], errors = [];
const step = (what, data = {}) => { steps.push({ what, ...data }); console.log('✓', what, JSON.stringify(data)); };
const shot = (page, file) => page.screenshot({ path: path.join(out, file) });
async function open(url, owner = false) {
  const b = await chromium.launch({ headless: true, channel: 'chromium', args: ['--force-device-scale-factor=2', '--window-size=1280,887'] });
  browsers.push(b);
  const c = await b.newContext({ viewport: null, locale: 'zh-CN' });
  // The local page must not discover credentials for its unrelated Linear integration.
  // The LAN page really hits the restricted listener; no private response is mocked.
  if (owner) await c.route('**/linear/board**', r => r.abort());
  await c.addInitScript(owner => {
    if (owner) localStorage.setItem('agent-office.profile', JSON.stringify({ name: '老板', color: '#4f86f7', look: { skin: 2, hair: 1, style: 0 } }));
    localStorage.setItem('agent-office.language', 'zh-CN');
    localStorage.setItem('agent-office.settings', JSON.stringify({ muted: true, notify: false, view: 'third', needsYouSound: 'off' }));
    localStorage.setItem('agent-office.visitor-guide', '1');
  }, owner);
  if (owner) {
    const key = office.signInLink().split('key=')[1];
    const r = await c.request.post(`${base}/api/link`, { headers: { origin: base }, data: { key } });
    assert.equal(r.status(), 200);
  }
  const p = await c.newPage(); p.sent = []; p.received = []; p.responses = [];
  p.on('pageerror', e => errors.push(e.message));
  p.on('response', r => p.responses.push({ url: r.url(), status: r.status() }));
  p.on('websocket', ws => {
    ws.on('framesent', f => { try { p.sent.push(JSON.parse(f.payload)); } catch {} });
    ws.on('framereceived', f => { try { p.received.push(JSON.parse(f.payload)); } catch {} });
  });
  await p.goto(url);
  return p;
}
const ready = p => p.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'), null, { timeout: 90000 });
async function stand(p, x, z, fx, fz) {
  await p.evaluate(({ x, z, fx, fz }) => {
    const p = window.__office.player; if (p.seat) p.stand(); p.clearKeys();
    p.pos.set(x, 0, z); p.vy = 0; p.facing = Math.atan2(fx - x, fz - z);
    p.camYaw = p.facing - Math.PI; p.camPitch = 0.35; p.camDist = 6; p.updateCamera(true);
  }, { x, z, fx, fz });
  await p.waitForTimeout(900);
}
async function chat(p, text) {
  await p.keyboard.press('KeyT'); await p.locator('#chat-input').fill(text); await p.keyboard.press('Enter');
}
async function desk(p) {
  await p.evaluate(() => {
    const o = window.__office, seats = [...o.store.workers.values()].map(w => w.deskId);
    const it = o.office.interactables.find(i => i.kind === 'desk' && seats.includes(i.deskId));
    if (!it) throw new Error('employee desk is absent');
    const at = o.world().desks.get(it.deskId)?.def ?? it;
    const ax = it.x - at.x, az = it.z - at.z, len = Math.hypot(ax, az) || 1;
    const p = o.player; p.clearKeys(); p.pos.set(it.x + ax / len * 0.4, 0, it.z + az / len * 0.4);
    p.facing = Math.atan2(at.x - p.pos.x, at.z - p.pos.z); p.camYaw = p.facing - Math.PI; p.updateCamera(true);
  });
  await p.waitForTimeout(900);
  assert.match(await p.locator('#hint').innerText(), /终端/);
}
let owner, guest;
try {
  owner = await open(base, true); await ready(owner);
  guest = await open(lan); await guest.locator('.charsel').waitFor();
  await guest.locator('.charsel input[type=text]').fill('局域网的小周');
  await shot(guest, '01-局域网地址选角色.png');
  await guest.locator('.charsel button[type=submit]').click(); await ready(guest);
  await guest.keyboard.press('Escape'); await owner.keyboard.press('Escape');
  const g = guest.received.find(m => m.t === 'welcome');
  assert.deepEqual(g.me, { admin: false, visitor: true, canGrantTerminals: false });
  assert.equal(g.floor, 'herdr-all'); assert.equal(new URL(guest.url()).hostname, ip);
  assert.ok(!JSON.stringify(g).includes(office.home));
  step('actual LAN URL, character form, forced visitor, same-office lobby', { lan, main: base, visitor: g.you });
  await stand(owner, 0, -3, 0, 0); await stand(guest, 0, 0, 0, -3);
  await guest.keyboard.down('KeyW'); await guest.waitForTimeout(400); await guest.keyboard.up('KeyW');
  await owner.waitForFunction(id => window.__office.store.peers.has(id), g.you);
  const moves = owner.received.filter(m => m.t === 'peer.move' && m.id === g.you && m.moving);
  assert.ok(moves.length > 0, 'native observer receives real keyboard movement');
  await chat(guest, '你好，我从局域网进来了');
  await owner.waitForFunction(() => document.querySelector('#chat-log')?.textContent.includes('你好，我从局域网进来了'));
  await chat(owner, '看见你了，欢迎来办公室');
  await guest.waitForFunction(() => document.querySelector('#chat-log')?.textContent.includes('看见你了，欢迎来办公室'));
  await guest.keyboard.press('KeyT'); await shot(guest, '02-访客大厅聊天.png'); await guest.keyboard.press('Escape');
  await owner.keyboard.press('KeyT'); await shot(owner, '03-本机老板看到访客和聊天.png'); await owner.keyboard.press('Escape');
  step('guest movement and mutual chat across two listeners', { movementMessages: moves.length });
  await guest.keyboard.press('KeyG'); await guest.locator('.emote-wheel:not(.hidden)').waitFor();
  await shot(guest, '04-自制信号轮盘.png'); await guest.locator('.emote-wheel button.emote').first().click();
  await owner.waitForFunction(id => window.__office.store.peers.has(id), g.you);
  await guest.waitForTimeout(500);
  assert.ok(owner.received.some(m => m.t === 'peer.emote' && m.id === g.you && m.emote === 'wave'));
  step('custom SVG emote wheel broadcasts wave');
  const floor = g.floors.find(f => f.id.startsWith('herdr-project-')).id;
  await guest.evaluate(id => window.__office.switchFloor(id), floor);
  await guest.waitForFunction(id => window.__office.store.floor === id, floor);
  await guest.waitForTimeout(1500);
  assert.equal(guest.sent.filter(m => m.t === 'live.watch' && m.workerIds?.length).length, 0);
  await desk(guest); await shot(guest, '05-未授权员工终端.png');
  const beforeRead = office.calls.filter(a => a[0] === 'pane').length;
  await guest.keyboard.press('KeyE');
  await guest.waitForTimeout(2200);
  assert.ok(guest.received.some(m => m.t === 'guard.escort' && m.phase === 'start'));
  await shot(guest, '06-偷看被保安押送.png');
  await guest.waitForFunction(() => window.__office.store.floor === 'herdr-all', null, { timeout: 10000 });
  await guest.waitForTimeout(700); await shot(guest, '07-回大厅仍在线.png');
  assert.equal(await guest.evaluate(() => window.__office.net.up), true);
  assert.equal(office.calls.filter(a => a[0] === 'pane').length, beforeRead);
  assert.ok(!guest.received.some(m => ['live.frame', 'term.snapshot', 'screen', 'desk.card'].includes(m.t)));
  const privateReply = await guest.request.get(`${lan}/api/services`); assert.equal(privateReply.status(), 403);
  step('E denied without pane reads, six-second escort, online lobby; private HTTP 403', { autoLiveWatch: 0 });
  assert.deepEqual(errors, []);
} finally {
  await writeFile(path.join(out, 'lan-visitor-steps.json'), JSON.stringify({ steps, errors, urls: { lan, main: base }, fixture: 'simulated Herdr; position/floor helpers only; real DOM keyboard and sockets', guestSent: guest?.sent, guestReceived: guest?.received, ownerReceived: owner?.received, responses: guest?.responses }, null, 2));
  for (const b of browsers) await b.close().catch(() => {});
  await office.cleanup(); await rm(stub, { recursive: true, force: true });
}
