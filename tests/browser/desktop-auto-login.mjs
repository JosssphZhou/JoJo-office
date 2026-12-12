// Real local HTTP, WebSocket, Electron entry and renderer; employee panes are isolated fixtures.
import { _electron } from 'playwright-core';
import { mkdtemp, mkdir, rm, writeFile, chmod } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { lanOffice } from '../support/lan-visitor-office.ts';
import { desktopLoginFile } from '../../src/server/desktop-login/index.ts';
const out = path.resolve(process.argv[2]);
await mkdir(out, { recursive: true });
const home = await mkdtemp(path.join(os.tmpdir(), 'office-desktop-login-e2e-'));
process.env.AGENT_OFFICE_KING = 'Demo Boss';
process.env.AGENT_OFFICE_PRESENCE_FILE = path.join(home, 'presence.json');
let office, app;
const log = [];
async function launch(profile, base) {
  app = await _electron.launch({ executablePath: path.resolve('desktop/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'),
    args: ['--force-device-scale-factor=2', path.resolve('desktop/test/auto-login-host.mjs')],
    env: { ...process.env, AGENT_OFFICE_DESKTOP_PORT: new URL(base).port,
      AGENT_OFFICE_DESKTOP_CONFIG: path.join(home, 'none.json'), AGENT_OFFICE_DESKTOP_LAUNCHD_LABEL: '',
      DESKTOP_TEST_USER_DATA: path.join(home, profile), DESKTOP_TEST_BASE: base }, timeout: 30000 });
  const page = await app.firstWindow();
  page.setDefaultTimeout(15000);
  await page.context().addInitScript(() => {
    localStorage.setItem('agent-office.language', 'zh-CN');
    localStorage.setItem('agent-office.profile', JSON.stringify({ name: '旧昵称', color: '#4f86f7', look: { skin: 2, hair: 1, style: 0 } }));
  });
  await page.waitForURL(url => url.origin === base);
  const initial = await page.evaluate(async () => ({ path: location.pathname, whoami: await (await fetch('/api/whoami')).json() }));
  log.push({ initialBeforeSavedAvatar: initial });
  await page.reload();
  await page.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'));
  return page;
}
async function shot(page, file) {
  await page.waitForTimeout(600); // Let the existing modal transition finish before capturing.
  const cdp = await page.context().newCDPSession(page);
  const { width, height, ratio } = await page.evaluate(() => ({ width: innerWidth, height: innerHeight, ratio: devicePixelRatio }));
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width, height, scale: 2 / ratio }, captureBeyondViewport: false });
  const png = Buffer.from(data, 'base64');
  assert.equal(png.readUInt32BE(16), width * 2);
  await writeFile(path.join(out, file), png);
}
const identity = page => page.evaluate(() => {
  const o = window.__office; return { name: o.store.peers.get(o.store.you)?.name, me: o.store.me, path: location.pathname };
});
try {
  office = await lanOffice(path.resolve('dist/public'), { king: 'Demo Boss' });
  const base = `http://127.0.0.1:${office.port}`;
  const page = await launch('signed-in', base);
  const who = await identity(page);
  assert.equal(who.name, 'Demo Boss');
  assert.equal(who.me.account.name, 'Demo Boss');
  assert.equal(who.path, '/');
  const windows = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map(w => ({ visible: w.isVisible(), focused: w.isFocused() })));
  assert.ok(windows.every(w => !w.visible && !w.focused));
  log.push({ startup: who, windows });
  await page.locator('button.dock-menu').click();
  await page.getByRole('menuitem', { name: /^设置/ }).click();
  await page.getByRole('button', { name: '更改外观', exact: true }).click();
  assert.equal(await page.getByRole('textbox', { name: '你的名字', exact: true }).inputValue(), 'Demo Boss');
  await shot(page, '01-启动已登录.png');
  await page.keyboard.press('Escape');
  if (await page.locator('.elevator .close').isVisible().catch(() => false)) await page.locator('.elevator .close').click();
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__office.player.enabled);
  await page.evaluate(() => {
    const p = window.__office.player; p.stand(); p.clearKeys(); p.view = 'first';
    p.pos.set(-16.5, 0, 6.5); p.vy = 0; p.camYaw = Math.PI / 2; p.lookPitch = 0; p.updateCamera(true);
  });
  await page.waitForFunction(() => document.querySelector('#hint')?.textContent?.includes('出门'));
  await page.keyboard.press('KeyE');
  await page.locator('.away-out').waitFor();
  await shot(page, '02-大门按E出门窗口.png');
  log.push({ door: await page.locator('.away-pick').allTextContents() });
  await page.locator('.away-pick[data-pick=hour]').click();
  await page.waitForFunction(() => window.__office.store.away?.status.state === 'out');
  log.push({ out: await (await fetch(base + '/away')).json() });
  await shot(page, '03-出门状态已记录.png');
  await app.close(); app = undefined;
  // A bad credential file must fall back without silently giving the old profile the boss session.
  await chmod(desktopLoginFile(office.port), 0o644);
  const fallback = await launch('untrusted-file', base);
  const observer = await identity(fallback);
  assert.equal(observer.name, '旧昵称');
  assert.equal(observer.me.account, undefined);
  await fallback.locator('button.dock-menu').click();
  await fallback.getByRole('menuitem', { name: /^设置/ }).click();
  await fallback.getByRole('button', { name: '更改外观和名字', exact: true }).click();
  assert.equal(await fallback.getByRole('textbox', { name: '你的名字', exact: true }).inputValue(), '旧昵称');
  await shot(fallback, '04-凭据权限错误回退旁观者.png');
  await fallback.keyboard.press('Escape');
  log.push({ unsafeFileFallback: observer });
  await fallback.evaluate(() => window.__office.net.send({ t: 'profile', name: 'Demo Boss' }));
  await fallback.waitForFunction(() => window.__office.store.peers.get(window.__office.store.you)?.name === 'Demo Boss');
  await fallback.evaluate(() => window.__office.net.send({ t: 'away.back' }));
  await new Promise(resolve => setTimeout(resolve, 200));
  assert.equal((await (await fetch(base + '/away')).json()).state, 'out');
  log.push({ sameNameObserverCannotChangeAway: true });
  await app.close(); app = undefined;
  await chmod(desktopLoginFile(office.port), 0o600);
  const lan = `http://127.0.0.1:${office.lanPort}`;
  const denied = await fetch(lan + '/api/term/anything');
  assert.equal(denied.status, 403);
  log.push({ visitorTerminalStatus: denied.status, visitorWhoami: await (await fetch(lan + '/api/whoami')).json() });
} finally {
  await app?.close();
  await office?.cleanup();
  await rm(home, { recursive: true, force: true });
  await writeFile(path.join(out, '结果.json'), JSON.stringify({ mode: 'Studio invisible Electron development instance, 2x screenshots; actual entry/session/HTTP/WS/UI; employee panes and task files use lanOffice fixtures; existing saved avatar injected in an isolated profile and page reloaded after checking initial whoami; unrelated Linear board requests blocked; camera placed at front door through debug entry; OS keyboard/mouse acceptance on Air not performed', log }, null, 2));
}
console.log(JSON.stringify(log));
