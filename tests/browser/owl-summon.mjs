// Calling the owl (features/owl/summon.ts, call.ts), end to end in a real browser, against the task's own
// office and an isolated herdr session of its own (never the boss's, never 4610), set up as in
// owl-press-e.mjs: tab 主对话 holds w1:p1, an unnamed claude running `cat`; w2:p1 is an employee (named after its workspace, 员工).
//
//   OFFICE_TEST_PASSWORD=<the office's password> HERDR_SOCKET_PATH=…/owl-e-test-<n>/herdr.sock \
//   node tests/browser/owl-summon.mjs http://127.0.0.1:<port> <evidence folder>
//
// The walk: 1. you up in the loft's lounge, the owl on its perch: Z, it flies over and lands on your shoulder,
// rides along as you walk, and E opens the main conversation's card. 2. The owl down in the hall looking over
// the employee's returned task, you up in the loft: Z, it finishes there, flies up the stairwell and in through
// the loft's door to you. 3. A teammate on the floor sees it fly to you. 4. Failure paths: E at an employee's
// desk with the owl on your shoulder opens the employee's terminal, not the owl's card; with no main conversation Z
// does nothing; a visitor (a page that hasn't signed in) presses Z and nothing comes. The errand is put on screen with __owl.show, the server's own owl messages held back
// meanwhile; the main conversation and its card are the real herdr session's.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const [base, out] = process.argv.slice(2);
const sock = process.env.HERDR_SOCKET_PATH ?? '';
const url = base ? new URL(base) : null;
if (!url || url.hostname !== '127.0.0.1' || url.port === '4610' || !out || !/owl-e-test-\d+/.test(sock) || !process.env.OFFICE_TEST_PASSWORD) throw new Error('Use 127.0.0.1 (not 4610), an owl-e-test-<n> herdr session, OFFICE_TEST_PASSWORD and an evidence folder');
await mkdir(out, { recursive: true });
const log = [];
const note = (what, value) => { log.push({ what, value }); console.log(what, typeof value === 'string' ? value : JSON.stringify(value)); };

const b = await chromium.launch({ headless: true, ...(process.env.OFFICE_BROWSER ? { executablePath: process.env.OFFICE_BROWSER } : { channel: 'chromium' }), args: ['--force-device-scale-factor=2', '--window-size=1440,987', '--use-angle=metal', '--enable-gpu'] });
const hold = { owl: false };
/** A page in the office as `name`: signed in with the office's password, or not (a visitor, see visitor-rules). */
async function open(name, signIn = true) {
  const c = await b.newContext({ viewport: null });
  if (signIn) await c.request.post(`${base}/api/login`, { data: { password: process.env.OFFICE_TEST_PASSWORD } });
  await c.addInitScript((name) => {
    localStorage.setItem('agent-office.profile', JSON.stringify({ name, color: '#4f86f7', look: { skin: 2, hair: 1, style: 0 } }));
    localStorage.setItem('agent-office.settings', JSON.stringify({ muted: true, notify: false, view: 'third', language: 'zh-CN', needsYouSound: 'off' }));
  }, name);
  await c.routeWebSocket(/\/ws/, (ws) => {
    const server = ws.connectToServer();
    server.onMessage((m) => { if (hold.owl && typeof m === 'string' && m.startsWith('{"t":"owl"')) return; ws.send(m); });
    ws.onMessage((m) => server.send(m));
  });
  const p = await c.newPage();
  p.errors = [];
  p.on('pageerror', (e) => { p.errors.push(e.message); console.log('ERR', name, e.message); });
  await p.goto(base + '/');
  await p.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'), null, { timeout: 90000 });
  const close = p.locator('.elevator .close');
  if (await close.isVisible().catch(() => false)) await close.click();
  await p.evaluate(() => window.__office.sky.show({ hour: 11, weather: 'clear' }));
  return p;
}
const p = await open('Demo Boss');
const frames = (n = 8) => p.evaluate((n) => new Promise((r) => { let i = 0; const f = () => (++i >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
let shotN = 0;
const shot = (name) => p.screenshot({ path: `${out}/${String(++shotN).padStart(2, '0')}-${name}.png` });
/** Pictures every `every` ms for `ms`, named after `name` and what the call is doing. */
async function film(name, ms, every = 250) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const t0 = Date.now();
    const phase = await p.evaluate(() => window.__owl.call.phase);
    await shot(`${name}-${phase}`);
    await p.waitForTimeout(Math.max(0, every - (Date.now() - t0)));
  }
}
const owlAt = () => p.evaluate(() => { const r = window.__owl.model.root.position; return { x: +r.x.toFixed(2), y: +r.y.toFixed(2), z: +r.z.toFixed(2) }; });
const phase = () => p.evaluate(() => window.__owl.call.phase);
const hint = () => p.evaluate(() => document.querySelector('#hint')?.textContent ?? '');
const cam = (pos, look) => p.evaluate(([pos, look]) => { const o = window.__office; o.player.updateCamera = () => { o.camera.position.set(...pos); o.camera.lookAt(...look); }; o.player.updateCamera(); }, [pos, look]);
const freeCam = () => p.evaluate(() => { delete window.__office.player.updateCamera; });
const place = (x, y, z, yaw) => p.evaluate(([x, y, z, yaw]) => { const pl = window.__office.player; pl.stand?.(); pl.clearKeys?.(); pl.pos.set(x, y, z); pl.vy = 0; pl.camYaw = yaw; }, [x, y, z, yaw]);

const owl = await p.evaluate(() => window.__office.store.owl);
assert.ok(owl, 'the owl stands for the test session’s main conversation');
note('main conversation', { workerId: owl.workerId, name: owl.worker.name });
hold.owl = true;
const show = (o) => p.evaluate(([v, o]) => window.__owl.show(o === null ? null : { ...v, ...o }), [owl, o]);
await show({ waiting: false, trip: null });
await frames(20);
note('owl at home', await owlAt());

// ---- 1. Up in the loft, across the room from the perch: Z, it flies over, lands on your shoulder and rides along; E opens its card.
await place(12.5, 3.02, 7.5, -2.2);
// A step forward, so you face the way the camera looks.
await p.keyboard.down('KeyW');
await p.waitForTimeout(250);
await p.keyboard.up('KeyW');
await frames(30);
await shot('在阁楼-雪鸮在栖架');
await p.keyboard.press('KeyZ');
await film('1-按Z后', 3200, 200);
assert.equal(await phase(), 'beside', 'on your shoulder');
const shoulder = await p.evaluate(() => { const o = window.__office; const r = window.__owl.model.root.position; return Math.hypot(r.x - o.player.pos.x, r.z - o.player.pos.z); });
note('owl from you, landed (m)', +shoulder.toFixed(2));
assert.ok(shoulder < 0.6);
note('hint with it on your shoulder', await hint());
assert.match(await hint(), /雪鸮[\s\S]*在肩上[\s\S]*E\s*终端/);
// Walk a few steps: it rides along.
await p.keyboard.down('KeyW');
await film('1-带着走', 1200, 200);
await p.keyboard.up('KeyW');
const walked = await p.evaluate(() => { const o = window.__office; const r = window.__owl.model.root.position; return Math.hypot(r.x - o.player.pos.x, r.z - o.player.pos.z); });
note('owl from you after walking (m)', +walked.toFixed(2));
assert.ok(walked < 0.6, 'still on your shoulder');
await p.keyboard.press('KeyE');
await p.waitForSelector('.staff-backdrop', { timeout: 8000 });
await p.waitForTimeout(1500);
const card = await p.evaluate(() => document.querySelector('.staff-backdrop')?.textContent ?? '');
note('card after E', card.slice(0, 120));
assert.match(card, /雪鸮/);
await shot('1-按E打开主对话卡片');
await p.keyboard.press('Escape');
await p.waitForSelector('.staff-backdrop', { state: 'detached', timeout: 5000 });

// ---- 2. Down in the hall over the employee's returned task; you up in the loft. Z: it comes once it has looked it over.
await p.evaluate(() => window.__owl.call.drop());
const alpha = await p.evaluate(() => [...window.__office.store.workers.values()].find((w) => w.id.endsWith('w2-p1')));
assert.ok(alpha, 'the employee in w2:p1 has a desk');
note('the employee', { id: alpha.id, name: alpha.name, desk: alpha.deskId });
await p.evaluate(([w]) => { const s = window.__office.store; window.__owl.show({ ...s.owl, trip: { id: 9101, errand: 'review', stops: [{ floor: s.floor, workerId: w.id, deskId: w.deskId }], ms: 16000, elapsed: 0 } }); }, [alpha]);
await place(11.2, 3.02, 9.9, -0.9);
// Facing out over the hall through the loft's west glass, the door at the top of the stairs on your left; the camera behind you.
await p.evaluate(() => { window.__office.player.facing = -Math.PI / 2; });
await cam([14.6, 5.2, 10.9], [6.5, 2.2, 8.6]);
await p.waitForTimeout(5200);
const atDesk = await owlAt();
note('owl at the employee’s desk', atDesk);
assert.ok(atDesk.y < 2, 'down in the hall');
await shot('2-雪鸮在大厅工位-国王在阁楼');
await p.keyboard.press('KeyZ');
note('phase right after Z, while it looks the task over', await phase());
await film('2-按Z后', 9000, 300);
assert.equal(await phase(), 'beside');
await freeCam();
await frames(20);
await shot('2-落在肩上');

// ---- 3. A teammate on the floor sees it fly to you.
const q = await open('同事');
await q.waitForTimeout(1500);
await p.evaluate(() => window.__owl.call.drop());
await p.keyboard.press('KeyZ');
await q.waitForTimeout(3500);
const seen = await q.evaluate(() => {
  const o = window.__office;
  const owl = window.__owl.model.root.position;
  const caller = o.remotes.get(window.__owl.call.who)?.person.root.position;
  return { phase: window.__owl.call.phase, who: window.__owl.call.who, fromThem: caller ? +Math.hypot(caller.x - owl.x, caller.z - owl.z).toFixed(2) : null };
});
note('the teammate’s page', seen);
assert.equal(seen.phase, 'beside');
assert.ok(seen.who && seen.fromThem < 0.8, 'on the caller’s shoulder on the teammate’s page');
// The teammate's camera on you, to see it there.
const king = await p.evaluate(() => window.__office.player.pos.toArray());
await q.evaluate(([x, y, z]) => { const o = window.__office; o.player.updateCamera = () => { o.camera.position.set(x + 1.6, y + 2.2, z + 2.2); o.camera.lookAt(x, y + 1.1, z); }; }, king);
await q.waitForTimeout(600);
await q.screenshot({ path: `${out}/${String(++shotN).padStart(2, '0')}-3-同事页面看到雪鸮在国王肩上.png` });
await q.context().close();

// ---- 4. Failure paths. E at an employee's desk with the owl on your shoulder: the employee's card.
const desk = await p.evaluate((id) => { const d = window.__office.world().desks.get(id); const v = d.group.position; return { x: v.x, z: v.z, rot: d.group.rotation.y }; }, alpha.deskId);
await place(desk.x + Math.sin(desk.rot) * 1.0, 0.02, desk.z + Math.cos(desk.rot) * 1.0, desk.rot);
await frames(30);
note('hint at the employee’s desk, the owl on your shoulder', await hint());
assert.match(await hint(), /员工/, 'the hint is the employee’s, not the owl’s');
await p.keyboard.press('KeyE');
await p.waitForSelector('.modal', { timeout: 8000 });
await p.waitForTimeout(1200);
const opened = await p.evaluate(() => [...document.querySelectorAll('.modal')].map((m) => m.textContent.slice(0, 80)).join(' | '));
note('what E at the desk opened', opened);
assert.doesNotMatch(opened, /雪鸮/, 'not the owl’s card');
await shot('4-肩上有雪鸮时在工位按E打开员工的终端');
// Esc goes to the terminal; ⌘Esc closes its window.
await p.keyboard.press('Meta+Escape');
await p.waitForFunction(() => !document.querySelector('.modal'), null, { timeout: 5000 });
// No main conversation: Z does nothing.
await p.evaluate(() => window.__owl.call.drop());
await show(null);
await p.waitForTimeout(300);
await p.keyboard.press('KeyZ');
await p.waitForTimeout(800);
note('phase after Z with no main conversation', await phase());
assert.equal(await phase(), 'idle');
await show({ waiting: false, trip: null });
// A visitor: Z does nothing, on their page or anyone else's.
hold.owl = false;
const v = await open('访客', false);
await v.waitForTimeout(1500);
note('the visitor page', await v.evaluate(() => ({ visitor: window.__office.store.me.visitor })));
await p.evaluate(() => window.__owl.call.drop());
await v.keyboard.press('KeyZ');
await v.waitForTimeout(1500);
const after = { visitor: await v.evaluate(() => window.__owl.call.phase), signedIn: await p.evaluate(() => window.__owl.call.phase) };
note('after a visitor’s Z', after);
assert.deepEqual(after, { visitor: 'idle', signedIn: 'idle' });
await v.context().close();

note('page errors', p.errors);
assert.deepEqual(p.errors, []);
await writeFile(`${out}/走查记录.json`, JSON.stringify(log, null, 2));
await b.close();
