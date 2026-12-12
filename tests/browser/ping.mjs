// Pings, from the page, on real local offices (never the live one): hold ⌥ (Alt) and drag on the office,
// the wheel opens, letting go on each of the eight drops that ping where the wheel opened, and a second
// browser on the same floor sees and hears it. Then what sends nothing (the middle, a right click, Esc,
// Show pings off), the Pings card in Settings, two visitors pinging each other (one on a demo employee)
// in the visitor office, and the original pictures when the office was started with a folder of them.
//   node --import tsx tests/browser/ping.mjs <evidence folder> [<folder of original files>]
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, copyFile, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../../src/server/config.ts';
import { startServer } from '../../src/server/server.ts';
import { featuresFromEnv } from '../../src/shared/features.ts';
import { PING_KINDS } from '../../src/shared/ping.ts';
import { startVisitorServer, VISITOR_DEFAULTS } from '../../src/server/visitor/server.ts';
import { GAME_WAD } from '../../src/server/ping/install.ts';
import { LOCAL_ASSET_FILES } from '../../src/server/ping/local-assets.ts';

const [out, originals] = process.argv.slice(2);
assert.ok(out && originals, 'give an evidence folder and a folder of original files');
await mkdir(out, { recursive: true });
const home = await mkdtemp(path.join(os.tmpdir(), 'ping-wheel-'));
const PASSWORD = 'isolated-ping-only';
const NAMES = ['危险', '推进', '正在路上', '全军出击', '请求协助', '需要视野', '敌人消失', '敌方视野'];
const offices = [], browsers = [], pages = [], steps = [], errors = [];
const configs = {};
const step = (what, data = {}) => { steps.push({ what, ...data }); console.log(`✓ ${what}`, Object.keys(data).length ? JSON.stringify(data) : ''); };

async function office(port, env = {}) {
  const repo = path.join(home, String(port));
  await mkdir(repo);
  execFileSync('git', ['init', '-q', repo]);
  const cfg = loadConfig([repo, '--home', path.join(repo, 'state'), '--host', '127.0.0.1', '--port', String(port), '--password', PASSWORD, '--no-open']);
  cfg.source = 'native';
  const app = await startServer(cfg, { features: featuresFromEnv(env) });
  offices.push(app);
  configs[port] = cfg;
  return `http://127.0.0.1:${port}`;
}

async function open(base, name, { visitor = false } = {}) {
  const browser = await chromium.launch({ headless: true, channel: 'chromium', args: ['--force-device-scale-factor=2', '--window-size=1440,987', '--autoplay-policy=no-user-gesture-required'] });
  browsers.push(browser);
  const context = await browser.newContext({ viewport: null, locale: 'zh-CN' });
  await context.addInitScript((name) => {
    localStorage.setItem('agent-office.profile', JSON.stringify({ name, color: '#4f86f7', look: { skin: 2, hair: 1, style: 0 } }));
    localStorage.setItem('agent-office.language', 'zh-CN');
    localStorage.setItem('agent-office.settings', JSON.stringify({ muted: false, volume: 0.7, notify: false, view: 'third' }));
  }, name);
  if (!visitor) assert.equal((await context.request.post(`${base}/api/login`, { data: { password: PASSWORD } })).status(), 200);
  const page = await context.newPage();
  pages.push(page);
  const cdp = await context.newCDPSession(page);
  const { windowId } = await cdp.send('Browser.getWindowForTarget');
  await cdp.send('Browser.setWindowBounds', { windowId, bounds: { width: 1440, height: 987 } });
  await page.waitForFunction(() => innerWidth === 1440 && innerHeight === 900 && devicePixelRatio === 2);
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  page.sent = [];
  page.got = [];
  page.on('websocket', (ws) => {
    ws.on('framesent', (f) => { try { const m = JSON.parse(f.payload); if (m.t === 'ping.send') page.sent.push(m); } catch {} });
    ws.on('framereceived', (f) => { try { const m = JSON.parse(f.payload); if (m.t === 'ping') page.got.push(m); } catch {} });
  });
  await page.goto(base);
  await page.waitForFunction(() => !!document.querySelector('.charsel') || window.__office?.net.up, null, { timeout: 60000 });
  if (await page.locator('.charsel').isVisible()) await page.locator('.charsel button').filter({ hasText: '进入办公室' }).click();
  await page.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'), null, { timeout: 60000 });
  await page.keyboard.press('Escape');
  await page.locator('.elevator .close').click({ timeout: 1000 }).catch(() => {});
  if (visitor) await page.locator('.visitor-guide .ui-close').click({ timeout: 5000 }).catch(() => {});
  return page;
}

async function stand(page, { x, y = 0, z, yaw = 0, pitch = 0.3, dist = 6 }) {
  await page.evaluate(({ x, y, z, yaw, pitch, dist }) => {
    const p = window.__office.player;
    p.stand(); p.clearKeys(); p.view = 'third'; p.pos.set(x, y, z); p.vy = 0;
    p.camYaw = yaw; p.camPitch = pitch; p.camDist = dist; p.updateCamera(true);
  }, { x, y, z, yaw, pitch, dist });
  await frames(page, 12);
}
async function frames(page, n) {
  const f = await page.evaluate(() => window.__office.renderer.info.render.frame);
  await page.waitForFunction(([f, n]) => window.__office.renderer.info.render.frame > f + n, [f, n]);
}
const shot = (page, name) => page.screenshot({ path: path.join(out, `${name}.png`) });

/** Holds ⌥, presses at (x, y), drags toward slice `i` (or `r` px straight up for the middle), real mouse and keys. */
async function wheel(page, x, y, i, { r = 150, release = true, before } = {}) {
  await page.mouse.move(x, y);
  await page.keyboard.down('Alt');
  await page.mouse.down();
  const a = ((i * 45 - 90) * Math.PI) / 180;
  await page.mouse.move(x + Math.cos(a) * r, y + Math.sin(a) * r, { steps: 12 });
  await page.waitForTimeout(180);
  if (before) await before();
  if (release) {
    await page.mouse.up();
    await page.keyboard.up('Alt');
  }
}
const pingsShown = (page) => page.evaluate(() => document.querySelectorAll('.ping-layer .ping').length);

try {
  // ---- The office: two people on one floor ------------------------------------------------------------
  const base = await office(4871);
  const a = await open(base, '信号测试甲');
  const b = await open(base, '信号测试乙');
  await a.waitForFunction(() => window.__office.store.peers.size === 2);
  await stand(a, { x: 0, z: 9 });
  await stand(b, { x: -3, z: 14, yaw: -0.15, pitch: 0.35, dist: 7 });

  // The wheel, open on 危险.
  await wheel(a, 720, 560, 0, { release: false });
  assert.equal(await a.locator('.ping-wheel.open').count(), 1, 'the wheel opens');
  assert.equal(await a.locator('.ping-wheel .center-txt').textContent(), '危险');
  await shot(a, '01-轮盘展开');
  step('Alt + drag opens the wheel, its top slice named 危险');
  await a.mouse.up();
  await a.keyboard.up('Alt');
  await a.waitForFunction(() => document.querySelectorAll('.ping-layer .ping').length === 1);
  await b.waitForFunction(() => document.querySelectorAll('.ping-layer .ping').length === 1);
  assert.equal(a.sent.length, 1);
  assert.equal(a.sent[0].kind, 'danger');
  await a.waitForTimeout(500);
  await shot(b, '10-另一个浏览器看到');
  await shot(a, '10-发出的浏览器');
  const heard = await b.evaluate(() => window.__sound.played['ping.danger'] ?? 0);
  assert.ok(heard >= 1, 'the second browser plays its sound');
  step('the second browser on the floor sees and hears the ping', { at: a.sent[0].at, target: a.sent[0].target, heard });
  await a.waitForFunction(() => document.querySelectorAll('.ping-layer .ping').length === 0, null, { timeout: 6000 });

  // Each of the eight, one at a time, each shot just after it pops up.
  const spots = [[560, 600], [880, 600], [720, 520], [600, 660], [840, 660], [720, 600], [560, 520], [880, 520]];
  for (const [i, kind] of PING_KINDS.entries()) {
    const sent = a.sent.length;
    await wheel(a, spots[i][0], spots[i][1], i);
    await a.waitForFunction(() => document.querySelectorAll('.ping-layer .ping').length >= 1);
    assert.equal(a.sent[sent].kind, kind);
    await a.waitForTimeout(450);
    await shot(a, `0${2 + Math.floor(i / 8)}-${i + 1}-${NAMES[i]}`);
    assert.ok(await a.evaluate((k) => window.__sound.played[`ping.${k}`] ?? 0, kind) >= 1, `${kind} played`);
    await a.waitForFunction(() => document.querySelectorAll('.ping-layer .ping').length === 0, null, { timeout: 6000 });
  }
  step('each of the eight slices drops its own ping, and plays its sound', { kinds: a.sent.slice(-8).map((m) => m.kind) });

  // ---- What sends nothing ----------------------------------------------------------------------------
  const before = a.sent.length;
  await wheel(a, 720, 560, 0, { r: 40 });
  await wheel(a, 720, 560, 2, { release: false });
  await a.mouse.down({ button: 'right' });
  await a.mouse.up({ button: 'right' });
  assert.equal(await a.locator('.ping-wheel.open').count(), 0, 'a right click closes the wheel');
  await a.mouse.up();
  await a.keyboard.up('Alt');
  await wheel(a, 720, 560, 4, { release: false });
  await a.keyboard.press('Escape');
  assert.equal(await a.locator('.ping-wheel.open').count(), 0, 'Esc closes the wheel');
  await a.mouse.up();
  await a.keyboard.up('Alt');
  await a.waitForTimeout(400);
  assert.equal(a.sent.length, before, 'nothing sent');
  assert.equal(await pingsShown(b), 0);
  step('the middle, a right click and Esc send nothing');

  // ---- Settings: the Pings card, then Show pings off --------------------------------------------------
  await a.keyboard.press('Tab');
  await a.locator('.menu-item').filter({ hasText: /设置/ }).click();
  await a.locator('.settings-tab').filter({ hasText: '声音与语音' }).click();
  const card = a.locator('.setting').filter({ has: a.locator('h4', { hasText: /^信号$/ }) });
  await card.scrollIntoViewIfNeeded();
  assert.match(await card.innerText(), /信号音量[\s\S]*显示信号/);
  await shot(a, '20-设置里的信号');
  await card.getByRole('radiogroup', { name: '显示信号' }).getByRole('radio', { name: '关闭' }).click();
  await shot(a, '21-关掉显示信号');
  await a.keyboard.press('Escape');
  await a.waitForTimeout(300);
  assert.equal(await a.evaluate(() => JSON.parse(localStorage.getItem('agent-office.ping')).show), false);
  step('Settings has the Pings card: a volume and Show pings, kept in the browser');
  const quiet = a.sent.length;
  await wheel(a, 720, 560, 0);
  await a.waitForTimeout(300);
  assert.equal(a.sent.length, quiet, 'with pings off, Alt + drag sends nothing');
  await b.waitForTimeout(400); // past the office's 300 ms
  await wheel(b, 720, 560, 6);
  await a.waitForFunction((n) => true, null);
  await b.waitForFunction(() => document.querySelectorAll('.ping-layer .ping').length === 1);
  await a.waitForTimeout(300);
  assert.equal(await pingsShown(a), 0, "with pings off, someone else's doesn't show");
  await shot(a, '22-关掉后看不到别人的信号');
  step('Show pings off: none sent, none shown');

  // ---- Settings: the game's files on this computer ----------------------------------------------------
  // First with no game: the switch says so and our own pictures stay.
  delete process.env.AGENT_OFFICE_PING_ASSETS;
  process.env.AGENT_OFFICE_PING_GAME_DIR = path.join(home, 'no-game-here');
  const settings = async () => {
    await a.keyboard.press('Tab');
    await a.locator('.menu-item').filter({ hasText: /设置/ }).click();
    await a.locator('.settings-tab').filter({ hasText: '声音与语音' }).click();
    const c = a.locator('.setting').filter({ has: a.locator('h4', { hasText: /^信号$/ }) });
    await c.scrollIntoViewIfNeeded();
    return c;
  };
  let pings = await settings();
  await pings.getByRole('radiogroup', { name: '显示信号' }).getByRole('radio', { name: '开启' }).click();
  const local = pings.locator('.ping-setting').filter({ hasText: '使用本机游戏素材' });
  await local.waitFor({ state: 'visible' });
  await a.waitForTimeout(500);
  await shot(a, '23-本机游戏素材开关');
  await local.getByRole('radiogroup', { name: '使用本机游戏素材' }).getByRole('radio', { name: '开启' }).click();
  await local.locator('.ui-note', { hasText: '没找到本机游戏，已用自制素材' }).waitFor();
  await a.waitForTimeout(500); // the chips' own transition
  await shot(a, '24-没装游戏');
  assert.equal(await a.locator('.ping-wheel image.icon').first().evaluate((i) => i.getAttribute('href').startsWith('/ping-assets/')), false);
  step('Use local game files with no game installed: a line says so, our own pictures stay');
  // Then a game is there (its files already unpacked into the office's cache, as a first unpacking leaves them).
  const game = path.join(home, 'game');
  await mkdir(path.dirname(path.join(game, GAME_WAD)), { recursive: true });
  await writeFile(path.join(game, GAME_WAD), 'stand-in archive');
  const wad = await stat(path.join(game, GAME_WAD));
  const cache = path.join(configs[4871].dataDir, 'ping-local-assets', createHash('sha256').update(`1:${game}:${wad.size}:${wad.mtimeMs}`).digest('hex').slice(0, 24));
  await mkdir(cache, { recursive: true });
  for (const f of LOCAL_ASSET_FILES) await copyFile(path.join(originals, f), path.join(cache, f));
  process.env.AGENT_OFFICE_PING_GAME_DIR = game;
  await local.getByRole('radiogroup', { name: '使用本机游戏素材' }).getByRole('radio', { name: '关闭' }).click();
  await a.waitForFunction(() => !document.querySelector('.ping-setting button:disabled'));
  await local.getByRole('radiogroup', { name: '使用本机游戏素材' }).getByRole('radio', { name: '开启' }).click();
  await a.waitForFunction(() => document.querySelector('.ping-wheel image.icon')?.getAttribute('href').startsWith('/ping-assets/'));
  assert.equal(await local.locator('.ui-note').isHidden(), true);
  await a.waitForTimeout(500);
  await shot(a, '25-用上本机游戏素材');
  await a.keyboard.press('Escape');
  await a.waitForTimeout(400);
  await wheel(a, 720, 560, 6, { release: false });
  await shot(a, '26-本机游戏素材轮盘');
  await a.mouse.up();
  await a.keyboard.up('Alt');
  await a.waitForFunction(() => [...document.querySelectorAll('.ping-layer .ping img')].some((i) => i.src.includes('/ping-assets/')));
  await a.waitForTimeout(450);
  await shot(a, '27-本机游戏素材落地');
  step('with a game on this computer: the switch turns the wheel and the pings over to its files at once');
  pings = await settings();
  await local.getByRole('radiogroup', { name: '使用本机游戏素材' }).getByRole('radio', { name: '关闭' }).click();
  await a.waitForFunction(() => !document.querySelector('.ping-wheel image.icon')?.getAttribute('href').startsWith('/ping-assets/'));
  await a.keyboard.press('Escape');
  step('turned off: back to our own pictures');
  delete process.env.AGENT_OFFICE_PING_GAME_DIR;

  // ---- The visitor office: two visitors ---------------------------------------------------------------
  const visitor = await startVisitorServer({ ...VISITOR_DEFAULTS, port: 4872, stateDir: path.join(home, 'visitor') });
  offices.push(visitor);
  const v1 = await open('http://127.0.0.1:4872', '访客小周', { visitor: true });
  const v2 = await open('http://127.0.0.1:4872', '访客小谢', { visitor: true });
  await v1.waitForFunction(() => window.__office.store.peers.size >= 2 && window.__office.workerViews.size > 0);
  // Over to a demo employee, facing them.
  const w = await v1.evaluate(() => {
    const [id, v] = [...window.__office.workerViews][0];
    const p = v.model.root.getWorldPosition(new window.__office.camera.position.constructor());
    return { id, x: p.x, y: p.y, z: p.z };
  });
  await stand(v1, { x: w.x, y: 0, z: w.z + 4.5, yaw: 0, pitch: 0.2, dist: 3.5 });
  await stand(v2, { x: w.x + 2.5, y: 0, z: w.z + 5, yaw: 0.4, pitch: 0.25, dist: 4 });
  await frames(v1, 30);
  const onWorker = await v1.evaluate((id) => {
    const at = window.__office.workerViews.get(id).model.root.getWorldPosition(new window.__office.camera.position.constructor());
    const v = at.setY(at.y + 1.0).project(window.__office.camera);
    return { x: ((v.x + 1) / 2) * innerWidth, y: ((1 - v.y) / 2) * innerHeight };
  }, w.id);
  await wheel(v1, onWorker.x, onWorker.y, 4);
  await v2.waitForFunction(() => document.querySelectorAll('.ping-layer .ping').length === 1);
  assert.equal(v1.sent.at(-1).kind, 'assist');
  const target = v2.got.at(-1).target;
  assert.equal(target.type, 'worker', 'it landed on the employee');
  await v1.waitForTimeout(450);
  await shot(v1, '30-访客甲对员工发信号');
  await shot(v2, '31-访客乙看到');
  assert.equal(await v1.evaluate(() => [...document.querySelectorAll('.ping-layer img')].every((i) => !i.src.includes('/ping-assets/'))), true, 'a visitor sees our own pictures');
  step('in the visitor office, one visitor pings a demo employee and the other sees it', { target });
  await v1.keyboard.press('Tab');
  await v1.locator('.menu-item').filter({ hasText: /设置/ }).click();
  await v1.locator('.settings-tab').filter({ hasText: '声音与语音' }).click();
  await v1.locator('.setting h4', { hasText: /^信号$/ }).waitFor();
  await v1.waitForTimeout(500);
  assert.equal(await v1.locator('.ping-setting:visible', { hasText: '使用本机游戏素材' }).count(), 0, 'a visitor has no switch');
  await v1.keyboard.press('Escape');
  step('a visitor has no switch for the game’s files');

  // ---- The original pictures, from a folder the office was started with ------------------------------
  if (originals) {
    process.env.AGENT_OFFICE_PING_ASSETS = originals;
    const orig = await office(4873, { AGENT_OFFICE_PING_ASSETS: originals });
    const o = await open(orig, '原版素材测试');
    await stand(o, { x: 0, z: 9 });
    await wheel(o, 720, 560, 3, { release: false });
    assert.match(await o.locator('.ping-wheel image.icon').first().getAttribute('href'), /^\/ping-assets\//);
    await shot(o, '40-原版素材轮盘');
    await o.mouse.up();
    await o.keyboard.up('Alt');
    await o.waitForFunction(() => document.querySelectorAll('.ping-layer .ping img').length === 2);
    await o.waitForTimeout(450);
    await shot(o, '41-原版素材落地');
    step('started with the original files: the wheel and the pings use them');
    await o.keyboard.press('Tab');
    await o.locator('.menu-item').filter({ hasText: /设置/ }).click();
    await o.locator('.settings-tab').filter({ hasText: '声音与语音' }).click();
    await o.locator('.setting h4', { hasText: /^信号$/ }).waitFor();
    await o.waitForTimeout(500);
    const said = await o.evaluate(() => fetch('/ping-assets/local').then((r) => r.json()));
    assert.equal(said.source, 'personal');
    assert.equal(await o.locator('.ping-setting:visible', { hasText: '使用本机游戏素材' }).count(), 0, 'files of its own: no switch');
    step('an office started with files of its own shows no switch: they always win');
  }
  assert.deepEqual(errors, []);
  console.log('ping checks passed');
} catch (e) {
  steps.push({ failure: String(e.stack ?? e) });
  for (const [i, p] of pages.entries()) await shot(p, `failure-${i}`).catch(() => {});
  console.error(e);
  process.exitCode = 1;
} finally {
  await writeFile(path.join(out, '端到端.json'), JSON.stringify({ pixels: 'Chromium --force-device-scale-factor=2, viewport:null', steps, errors }, null, 2));
  for (const b of browsers) await b.close();
  for (const o of offices) { await o.shutdown?.(); o.server?.closeAllConnections?.(); }
  await rm(home, { recursive: true, force: true });
}
