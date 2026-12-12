// E at the owl (features/owl/press.ts), end to end in a real browser, against the task's own office and an
// isolated herdr session of its own (never the boss's, never 4610):
//
//   herdr --session owl-e-test-<n> server                    # in the background, HERDR_* cleared
//   HERDR_SOCKET_PATH=~/.config/herdr/sessions/owl-e-test-<n>/herdr.sock \
//   AGENT_OFFICE_HERDR=1 AGENT_OFFICE_OWL=1 node --import tsx src/server/cli.ts --port <port> --home <temp>
//   HERDR_SOCKET_PATH=… node tests/browser/owl-press-e.mjs http://127.0.0.1:<port> <evidence folder>
//
// In the session: tab 主对话 holds w1:p1, reported as an unnamed claude and running `cat` (it never answers).
// The walk: up to the perch, the hint; E opens the main conversation's card and its terminal; the owl out on
// an errand, the hint says so and E opens nothing until it has landed; no main conversation to tell apart (a
// second unnamed pane, the tab renamed): the empty perch, no key in the hint, and E only says so; the owl close up, no name tag;
// a click on it still opens the card. Errands are put on screen with __owl.show, the server's own owl
// messages held back meanwhile; the main conversation and its card are the real herdr session's.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const [base, out] = process.argv.slice(2);
const sock = process.env.HERDR_SOCKET_PATH ?? '';
const url = base ? new URL(base) : null;
if (!url || url.hostname !== '127.0.0.1' || url.port === '4610' || !out || !/owl-e-test-\d+/.test(sock)) throw new Error('Use 127.0.0.1 (not 4610), an owl-e-test-<n> herdr session and an evidence folder');
const session = sock.match(/owl-e-test-\d+/)[0];
await mkdir(out, { recursive: true });
const herdr = (...args) => execFileSync('herdr', args, { encoding: 'utf8' });
const log = [];
const note = (what, value) => { log.push({ what, value }); console.log(what, typeof value === 'string' ? value : JSON.stringify(value)); };

const b = await chromium.launch({ headless: true, channel: 'chromium', args: ['--force-device-scale-factor=2', '--window-size=1440,987', '--use-angle=metal', '--enable-gpu'] });
const c = await b.newContext({ viewport: null });
await c.addInitScript(() => {
  localStorage.setItem('agent-office.profile', JSON.stringify({ name: 'Demo Boss', color: '#4f86f7', look: { skin: 2, hair: 1, style: 0 } }));
  localStorage.setItem('agent-office.settings', JSON.stringify({ muted: true, notify: false, view: 'third', language: 'zh-CN' }));
});
const hold = { owl: false };
await c.routeWebSocket(/\/ws/, (ws) => {
  const server = ws.connectToServer();
  server.onMessage((m) => { if (hold.owl && typeof m === 'string' && m.startsWith('{"t":"owl"')) return; ws.send(m); });
  ws.onMessage((m) => server.send(m));
});
const p = await c.newPage();
const errors = [];
p.on('pageerror', (e) => { errors.push(e.message); console.log('ERR', e.message); });
await p.goto(base + '/');
await p.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'), null, { timeout: 90000 });
await p.waitForTimeout(1500);
await p.evaluate(() => window.__office.sky.show({ hour: 11, weather: 'clear' }));

const frames = (n = 8) => p.evaluate((n) => new Promise((r) => { let i = 0; const f = () => (++i >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
const shot = (name) => p.screenshot({ path: `${out}/${name}.png` });
const hint = () => p.evaluate(() => document.querySelector('#hint')?.textContent ?? '');
const cardOpen = () => p.evaluate(() => !!document.querySelector('.staff-backdrop'));
const cam = (pos, look) => p.evaluate(([pos, look]) => { const o = window.__office; o.player.updateCamera = () => { o.camera.position.set(...pos); o.camera.lookAt(...look); }; o.player.updateCamera(); }, [pos, look]);
const freeCam = () => p.evaluate(() => { delete window.__office.player.updateCamera; });

const owl = await p.evaluate(() => window.__office.store.owl);
assert.ok(owl, 'the owl stands for the test session’s main conversation');
note('main conversation', { workerId: owl.workerId, name: owl.worker.name });
hold.owl = true;
const show = (o) => p.evaluate(([v, o]) => window.__owl.show(o === null ? null : { ...v, ...o }), [owl, o]);
await show({ waiting: false, trip: null });
await frames(20);
const H = await p.evaluate(() => { const r = window.__owl.model.root.position; return { x: r.x, y: r.y, z: r.z }; });
note('owl at home', H);
/** You on the loft, beside the perch, facing it; the camera behind you, the owl and the hint bar in view. */
const byPerch = async () => {
  await p.evaluate(({ x, z }) => { const pl = window.__office.player; pl.stand?.(); pl.clearKeys?.(); pl.pos.set(x - 0.7, 3.02, z + 0.9); pl.vy = 0; pl.camYaw = 2.6; }, H);
  await cam([H.x - 0.6, H.y + 1.2, H.z + 2.6], [H.x + 0.3, H.y + 0.1, H.z + 0.3]);
  await frames(12);
};

// 1. Up to the perch: the hint says only the owl and E for its terminal.
await byPerch();
const atPerch = await hint();
note('hint at the perch', atPerch);
assert.match(atPerch, /雪鸮/);
assert.doesNotMatch(atPerch, /在栖架/);
assert.match(atPerch, /E\s*终端/);
assert.doesNotMatch(atPerch, /·/);
await shot('1-走近栖架的提示栏');

// 2. E opens the main conversation's card, with its terminal: the same card a click opens.
await p.keyboard.press('KeyE');
await p.waitForSelector('.staff-backdrop', { timeout: 8000 });
await p.waitForTimeout(3000);
const card = await p.evaluate(() => ({ text: document.querySelector('.staff-backdrop')?.textContent ?? '', terminal: !!document.querySelector('.staff-backdrop .xterm, .staff-backdrop canvas, .staff-backdrop .staff-term') }));
note('card after E', { terminal: card.terminal, text: card.text.slice(0, 160) });
assert.ok(card.terminal, 'the card holds the live terminal');
await shot('2-按E打开的卡片和终端');
await p.keyboard.press('Escape');
await p.waitForSelector('.staff-backdrop', { state: 'detached', timeout: 5000 });

// 3. Waiting on the boss's desk: the hint stays the owl and E for its terminal.
await show({ waiting: true, trip: null });
await frames(30);
const W = await p.evaluate(() => { const r = window.__owl.model.root.position; return { x: r.x, z: r.z }; });
await p.evaluate(({ x, z }) => { const pl = window.__office.player; pl.pos.set(x - 0.9, 3.02, z + 0.5); pl.vy = 0; }, W);
await cam([W.x + 0.7, H.y + 0.9, W.z + 2.2], [W.x - 0.3, H.y - 0.3, W.z]);
await frames(12);
const atDesk = await hint();
note('hint while it waits on the desk', atDesk);
assert.match(atDesk, /雪鸮/);
assert.doesNotMatch(atDesk, /等你回复/);
await shot('3-等你回复的提示栏');

// 4. Out on an errand: the hint names only the owl, and E cuts nothing short; the card opens once it has landed.
await show({ waiting: false, trip: { id: 9001, errand: 'collect', stops: [{ floor: '' }], ms: 9000, elapsed: 0 } });
await byPerch();
await p.waitForTimeout(1200);
const flying = await hint();
note('hint while it flies', flying);
assert.match(flying, /雪鸮/);
assert.doesNotMatch(flying, /送信中/);
await shot('4-飞行中走近的提示栏');
await p.keyboard.press('KeyE');
await p.waitForTimeout(2500);
assert.equal(await cardOpen(), false, 'no card while it flies');
note('card open 2.5 s after E in flight', false);
await p.waitForSelector('.staff-backdrop', { timeout: 12000 });
const landed = await p.evaluate(() => { const r = window.__owl.model.root.position; return { x: r.x, y: r.y, z: r.z }; });
note('card opened once it landed, owl at', landed);
assert.ok(Math.hypot(landed.x - H.x, landed.z - H.z) < 0.05, 'home when the card opened');
await shot('4b-落下后打开卡片');
await p.keyboard.press('Escape');
await p.waitForSelector('.staff-backdrop', { state: 'detached', timeout: 5000 });

// 5. No main conversation to tell apart, from the real herdr session: a second unnamed pane, the tab renamed.
hold.owl = false;
const split = JSON.parse(herdr('pane', 'split', 'w1:p1', '--direction', 'right', '--no-focus')).result.pane.pane_id;
herdr('pane', 'report-agent', '--source', session, '--agent', 'claude', '--state', 'idle', split);
herdr('tab', 'rename', 'w1:t1', '测试');
await p.waitForFunction(() => !window.__office.store.owl, null, { timeout: 30000 });
await byPerch();
const missing = await hint();
note('hint at the empty perch', missing);
assert.match(missing, /雪鸮[\s\S]*找不到主对话/);
assert.doesNotMatch(missing, /终端/);
await p.keyboard.press('KeyE');
await p.waitForFunction(() => [...document.querySelectorAll('.ui-toast')].some((t) => t.textContent.includes('找不到主对话')), null, { timeout: 5000 });
await p.waitForTimeout(400);
assert.equal(await cardOpen(), false, 'nothing opens');
await shot('5-认不出主对话时按E');
herdr('pane', 'close', split);
herdr('tab', 'rename', 'w1:t1', '主对话');
await p.waitForFunction(() => !!window.__office.store.owl, null, { timeout: 30000 });
await p.waitForFunction(() => !window.__office.store.owl?.trip, null, { timeout: 30000 });

// 6. The owl close up: no name tag over its head.
hold.owl = true;
await show({ waiting: false, trip: null });
await p.waitForFunction(() => !document.querySelector('.ui-toast'), null, { timeout: 15000 }).catch(() => {});
// In front of it (it faces out over the desks, PERCH_SPOT's yaw), with you just behind the camera so it looks this way.
const yaw = await p.evaluate(() => window.__owl.model.root.rotation.y);
await p.evaluate(([x, z]) => { const pl = window.__office.player; pl.pos.set(x, 3.02, z); pl.vy = 0; }, [H.x + Math.sin(yaw) * 2.2, H.z + Math.cos(yaw) * 2.2]);
await frames(40);
await cam([H.x + Math.sin(yaw) * 1.3, H.y + 0.2, H.z + Math.cos(yaw) * 1.3], [H.x, H.y + 0.45, H.z]);
await frames(12);
const sprites = await p.evaluate(() => { let n = 0; window.__owl.model.root.traverse((o) => { if (o.isSprite) n++; }); return n; });
note('sprites on the owl', sprites);
assert.equal(sprites, 0);
await shot('6-信鸮头顶没有名牌');

// 7. A click on it still opens the card.
await cam([H.x - 0.6, H.y + 1.2, H.z + 2.6], [H.x + 0.3, H.y + 0.1, H.z + 0.3]);
await frames(12);
const xy = await p.evaluate(() => { const r = window.__owl.model.root; const v = r.position.clone(); v.y += 0.3; v.project(window.__office.camera); const c = document.querySelector('canvas').getBoundingClientRect(); return { x: c.left + (v.x + 1) / 2 * c.width, y: c.top + (1 - v.y) / 2 * c.height }; });
await p.mouse.click(xy.x, xy.y);
await p.waitForSelector('.staff-backdrop', { timeout: 8000 });
note('a click on the owl opens the card', true);
await p.waitForTimeout(1500);
await shot('7-点击信鸮仍打开卡片');
await p.keyboard.press('Escape');
await freeCam();

note('page errors', errors);
assert.deepEqual(errors, []);
await writeFile(`${out}/走查记录.json`, JSON.stringify(log, null, 2));
await b.close();
