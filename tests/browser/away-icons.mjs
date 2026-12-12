// Real local offices and two independent browsers; never opens the live office or a herdr pane.
// node --import tsx tests/browser/away-icons.mjs <evidence folder> [regression]
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../../src/server/config.ts';
import { startServer } from '../../src/server/server.ts';
import { featuresFromEnv } from '../../src/shared/features.ts';
import { startVisitorServer, VISITOR_DEFAULTS } from '../../src/server/visitor/server.ts';

const [out, mode] = process.argv.slice(2);
assert.ok(out, 'give an evidence folder');
await mkdir(out, { recursive: true });
const home = await mkdtemp(path.join(os.tmpdir(), 'away-icons-'));
const king = '图标测试老板';
const employee = '普通员工小林';
const offices = [], browsers = [], pages = [], steps = [], errors = [];
let idle = 0, poll = async () => {};
async function office(enabled, port) {
  const repo = path.join(home, String(port));
  await mkdir(repo);
  execFileSync('git', ['init', '-q', repo]);
  const cfg = loadConfig([repo, '--home', path.join(repo, 'state'), '--host', '127.0.0.1', '--port', String(port), '--password', 'isolated-icons-only', '--no-open']);
  cfg.source = 'native';
  const env = enabled ? { AGENT_OFFICE_KING: king, AGENT_OFFICE_PRESENCE_FILE: path.join(repo, 'presence.json') } : {};
  const app = await startServer(cfg, { features: featuresFromEnv(env), away: { env,
    readIdle: async () => idle,
    every: tick => { if (enabled) poll = tick; return () => {}; },
  } });
  offices.push(app);
  const invite = app.accounts.invite('isolated browser fixture', 'member', employee);
  assert.notEqual(typeof invite, 'string', 'create a member account in this disposable office');
  const account = await app.accounts.join(invite.token, employee, 'isolated-icons-only');
  assert.notEqual(typeof account, 'string', 'the test employee has a real member account');
  return { base: `http://127.0.0.1:${port}`, file: env.AGENT_OFFICE_PRESENCE_FILE };
}
async function open(base, name) {
  const browser = await chromium.launch({ headless: true, channel: 'chromium', args: ['--force-device-scale-factor=2', '--window-size=1440,987'] });
  browsers.push(browser);
  const context = await browser.newContext({ viewport: null, locale: 'zh-CN' });
  await context.addInitScript(name => {
    localStorage.setItem('agent-office.profile', JSON.stringify({ name, color: '#4f86f7', look: { skin: 2, hair: 1, style: 0 } }));
    localStorage.setItem('agent-office.language', 'zh-CN');
    localStorage.setItem('agent-office.settings', JSON.stringify({ muted: true, notify: false, view: 'third' }));
  }, name);
  const signed = await context.request.post(`${base}/api/login`, { data: { ...(name === employee ? { name } : {}), password: 'isolated-icons-only' } });
  assert.equal(signed.status(), 200);
  const page = await context.newPage(); pages.push(page);
  const cdp = await context.newCDPSession(page);
  const { windowId } = await cdp.send('Browser.getWindowForTarget');
  await cdp.send('Browser.setWindowBounds', { windowId, bounds: { width: 1440, height: 987 } });
  await page.waitForFunction(() => innerWidth === 1440 && innerHeight === 900 && devicePixelRatio === 2);
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(base);
  await page.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'));
  await page.keyboard.press('Escape');
  await stand(page, { x: 0, z: 9 });
  return page;
}
const state = (page, s) => page.waitForFunction(s => window.__office.store.away?.status.state === s, s);
async function people(page) {
  const chip = page.locator('.dock-panel').filter({ hasText: '同事' });
  if (await chip.getAttribute('aria-pressed') !== 'true') await chip.click();
  await page.locator('#people-panel').waitFor({ state: 'visible' });
}
async function shot(page, name) {
  await page.screenshot({ path: path.join(out, `${name}.png`), animations: 'disabled' });
}
async function check(page, s) {
  await state(page, s);
  const rows = await page.locator('#people li').evaluateAll(rows => rows.map(row => ({
    name: row.querySelector('.name')?.textContent,
    icon: row.querySelector('.away-icon')?.dataset.state ?? null,
    label: row.querySelector('.away-icon')?.getAttribute('aria-label'),
  })));
  const boss = rows.find(r => r.name?.trim().startsWith(king));
  assert.ok(boss, 'the boss is in the real people list');
  assert.equal(boss.icon, s === 'here' ? null : s, 'boss row follows away');
  assert.ok(rows.filter(r => r !== boss).every(r => r.icon === null), 'other people have no away icon');
  steps.push({ state: s, rows });
}
async function stand(page, pos) {
  await page.evaluate(({ x, y = 0, z, yaw = 0 }) => {
    const p = window.__office.player;
    p.stand(); p.clearKeys(); p.view = 'third'; p.pos.set(x, y, z); p.vy = 0;
    p.camYaw = yaw; p.camPitch = .25; p.camDist = 5; p.updateCamera(true);
  }, pos);
  const f = await page.evaluate(() => window.__office.renderer.info.render.frame);
  await page.waitForFunction(f => window.__office.renderer.info.render.frame > f + 12, f);
}
try {
  const on = await office(true, 4744);
  const boss = await open(on.base, king), staff = await open(on.base, employee);
  const member = await staff.evaluate(() => window.__office.store.me);
  assert.equal(member.admin, false);
  assert.equal(member.account.role, 'member');
  steps.push({ employee: member });
  await staff.waitForFunction(() => window.__office.store.peers.size === 2);
  await people(staff);
  await shot(staff, '00-打开同事列表');
  if (mode === 'regression') {
    // Drives the real server's existing action message, without replacing the store or WebSocket.
    await boss.evaluate(() => window.__office.net.send({ t: 'act', smoke: true }));
    await check(staff, 'smoke');
    await shot(staff, '01-抽烟');
  } else {
    await check(staff, 'here');
    await people(boss);
    await stand(boss, { x: -8.2, z: 15.45, yaw: Math.PI });
    await boss.keyboard.press('KeyE');
    await check(staff, 'smoke'); await shot(staff, '01-抽烟');
    await check(boss, 'smoke'); await shot(boss, '02-老板同事列表');
    // Let the existing return-input cooldown elapse before each next user path.
    await boss.waitForTimeout(31000); await boss.keyboard.press('KeyQ');
    await check(staff, 'here'); await shot(staff, '03-回来无图标');
    await stand(boss, { x: -17.1, z: 6.5, yaw: Math.PI / 2 });
    await boss.keyboard.press('KeyE'); await boss.locator('.away-out').waitFor();
    await shot(boss, '04-大门出门选择');
    await boss.locator('.away-pick[data-pick="hour"]').click();
    await check(staff, 'out'); await shot(staff, '05-出门');
    await staff.locator('.away-icon').hover();
    await staff.locator('.ui-tooltip-text').waitFor({ state: 'visible' });
    assert.equal(await staff.locator('.ui-tooltip-text').evaluate(el => el.matches(':popover-open')), true, 'tooltip escapes the scrolling panel in the top layer');
    assert.match(await staff.locator('.ui-tooltip-text').innerText(), /出门，约 \d{2}:\d{2} 回来/);
    assert.equal(await staff.locator('.ui-tooltip-text').evaluate(el => {
      const r = el.getBoundingClientRect();
      return r.left >= 8 && r.top >= 8 && r.right <= innerWidth - 8 && r.bottom <= innerHeight - 8;
    }), true, 'tooltip fits on screen');
    await shot(staff, '06-悬停提示');
    await staff.mouse.move(700, 700);
    await staff.locator('#project').click(); await staff.locator('.floor-menu').waitFor();
    await shot(staff, '07-楼层菜单'); await staff.keyboard.press('Escape');
    await boss.waitForTimeout(31000); await boss.keyboard.press('KeyQ'); await check(staff, 'here');
    await stand(boss, { x: 5, y: -3.6, z: -11.1 });
    await boss.keyboard.press('KeyE'); await check(staff, 'ride'); await shot(staff, '08-骑车');
    await boss.waitForTimeout(31000); await boss.keyboard.press('KeyQ'); await check(staff, 'here');
    // OS inactivity is the sole simulated input: call the real server's registered polling callback.
    idle = 16 * 60_000; await poll();
    await check(staff, 'idle'); await shot(staff, '09-离开电脑');
    steps.push({ disk: JSON.parse(await readFile(on.file, 'utf8')), simulated: 'OS idle read: 16 minutes; polling callback invoked directly' });
    // Failure path: a normal employee cannot change the boss's state through the server.
    await staff.evaluate(() => window.__office.net.send({ t: 'away.ride' }));
    await staff.waitForTimeout(500); await check(staff, 'idle'); await shot(staff, '10-员工不能改老板状态');
  }
  const off = await office(false, 4745);
  for (const p of [boss, staff]) await p.context().request.post(`${off.base}/api/login`, { data: { ...(p === staff ? { name: employee } : {}), password: 'isolated-icons-only' } });
  await boss.goto(off.base); await boss.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'));
  await staff.goto(off.base); await staff.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading') && window.__office.store.peers.size === 2);
  await staff.keyboard.press('Escape'); await stand(staff, { x: 0, z: 9 }); await people(staff);
  assert.equal(await staff.evaluate(() => window.__office.store.away), null);
  assert.equal(await staff.locator('#people .away-icon').count(), 0);
  await shot(staff, '11-功能关闭');
  steps.push('feature disabled: same real boss and employee, no icons');
  const visitor = await startVisitorServer({ ...VISITOR_DEFAULTS, port: 4748, stateDir: path.join(home, 'visitor') });
  offices.push(visitor);
  await staff.goto('http://127.0.0.1:4748');
  await staff.waitForFunction(() => !!document.querySelector('.charsel') || window.__office?.net.up);
  if (await staff.locator('.charsel').isVisible()) await staff.locator('.charsel button').filter({ hasText: '进入办公室' }).click();
  await staff.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'));
  await staff.keyboard.press('Escape');
  await staff.evaluate(() => document.querySelector('#people-panel').classList.remove('hud-off'));
  assert.equal(await staff.evaluate(() => window.__office.store.away), null);
  assert.equal(await staff.locator('#people .away-icon').count(), 0);
  await shot(staff, '12-访客模式');
  steps.push('real visitor server: no away state or icons');
  assert.deepEqual(errors, []);
  console.log('away icon checks passed');
} catch (e) {
  steps.push({ failure: String(e.stack ?? e) });
  for (const [i, p] of pages.entries()) await shot(p, `failure-${i}`).catch(() => {});
  console.error(String(e)); process.exitCode = 1;
} finally {
  await writeFile(path.join(out, '端到端.json'), JSON.stringify({ home, mode: mode ?? 'real', pixels: 'Chromium --force-device-scale-factor=2, viewport:null', steps, errors }, null, 2));
  for (const b of browsers) await b.close();
  for (const o of offices) { await o.shutdown(); o.server.closeAllConnections(); }
}
