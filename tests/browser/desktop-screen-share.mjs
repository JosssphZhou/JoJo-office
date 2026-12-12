import { _electron, chromium } from 'playwright-core';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
const [base, out] = process.argv.slice(2);
if (!base || !out || new URL(base).hostname !== '127.0.0.1') throw new Error('Use an isolated test office');
await mkdir(out, { recursive: true });
const home = await mkdtemp(path.join(os.tmpdir(), 'office-screen-electron-'));
const log = [];
const browser = await chromium.launch({ channel: 'chromium', headless: true,
  args: ['--force-device-scale-factor=2', '--window-size=1440,1000'] });
let app;
try {
  app = await _electron.launch({ executablePath: path.resolve('desktop/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'),
    timeout: 30000,
    args: ['--force-device-scale-factor=2', process.env.SCREEN_TEST_ENTRY ?? path.resolve('desktop/test/screen-share-host.mjs')],
    env: { ...process.env, AGENT_OFFICE_DESKTOP_PORT: new URL(base).port,
      AGENT_OFFICE_DESKTOP_LAUNCHD_LABEL: '', AGENT_OFFICE_DESKTOP_CONFIG: path.join(home, 'none.json'),
      SCREEN_TEST_USER_DATA: home, SCREEN_TEST_BASE: base },
  });
  const a = await app.firstWindow();
  // macOS can report a different renderer ratio despite the launch flag. Capture at
  // exactly two output pixels per CSS pixel without device emulation or changing page zoom.
  const cdp = await a.context().newCDPSession(a);
  const desktopShot = async (file, element) => {
    const { width, height, ratio } = await a.evaluate(() => ({ width: innerWidth, height: innerHeight, ratio: devicePixelRatio }));
    const bounds = element ? await element.boundingBox() : { x: 0, y: 0, width, height };
    const clip = { x: Math.floor(bounds.x), y: Math.floor(bounds.y), width: Math.ceil(bounds.width), height: Math.ceil(bounds.height), scale: 2 / ratio };
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', clip, captureBeyondViewport: false });
    const png = Buffer.from(data, 'base64');
    assert.equal(png.readUInt32BE(16), clip.width * 2);
    assert.equal(png.readUInt32BE(20), clip.height * 2);
    await writeFile(file, png);
    log.push({ screenshot: path.basename(file), renderScale: ratio, outputScale: 2 });
  };
  a.setDefaultTimeout(30000);
  a.on('pageerror', e => log.push({ error: e.message }));
  await a.waitForURL(url => url.origin === base);
  await a.evaluate(() => {
    localStorage.setItem('agent-office.profile', JSON.stringify({ name: '桌面甲', color: '#4f86f7', look: { skin: 2, hair: 1, style: 0 } }));
    localStorage.setItem('agent-office.language', 'zh-CN');
  });
  await a.reload();
  await a.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'), null, { timeout: 60000 });
  log.push({ ready: await a.evaluate(async () => ({ bridge: !!window.officeScreenCapture,
    status: await window.officeScreenCapture?.status(), focus: document.hasFocus() })) });
  const context = await browser.newContext({ locale: 'zh-CN', viewport: null });
  await context.route('**/linear/board?*', route => route.fulfill({ json: { sample: true } }));
  await context.addInitScript(() => localStorage.setItem('agent-office.profile', JSON.stringify({ name: '桌面接收乙', color: '#ef476f', look: { skin: 2, hair: 1, style: 0 } })));
  const b = await context.newPage();
  await b.goto(base);
  await b.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'));
  await a.evaluate(() => {
    const capture = navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getDisplayMedia = async (...args) => {
      try { return await capture(...args); }
      catch (error) { window.__captureError = { name: error.name, message: error.message }; throw error; }
    };
  });
  await a.locator('button.dock-menu').click();
  await a.locator('.hud-menu').evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)));
  await desktopShot(`${out}/桌面-发起菜单.png`);
  // App language follows the Chromium runtime; support either built-in language.
  await a.getByRole('menuitem', { name: /^(共享屏幕|Share screen)$/ }).click();
  try {
    await a.waitForFunction(() => window.__voice.sharing, null, { timeout: 15000 });
  } catch (error) {
    log.push({ failed: await a.evaluate(() => ({ sharing: window.__voice?.sharing,
      bridge: !!window.officeScreenCapture, error: window.__captureError, focus: document.hasFocus(),
      alerts: [...document.querySelectorAll('#toasts')].map(e => e.textContent) })),
      host: await app.evaluate(() => ({ trace: globalThis.screenTestTrace, requests: globalThis.screenTestRequests })) });
    await desktopShot(`${out}/桌面-发起失败.png`);
    throw error;
  }
  const id = await a.evaluate(() => window.__office.store.you);
  await b.waitForFunction(id => window.__voice.remoteScreens().has(id), id);
  await b.waitForFunction(() => window.__office.office.tvScreen.material.map?.image.videoWidth > 0);
  const host = await app.evaluate(() => ({ requests: globalThis.screenTestRequests, picker: globalThis.screenTestPickerOptions }));
  assert.ok(host.requests > 0, 'the real Electron display handler receives the menu request');
  assert.deepEqual(host.picker, { useSystemPicker: true });
  await b.waitForFunction(async id => {
    const stats = [...(await window.__voice.conns.get(id).pc.getStats()).values()];
    return stats.some(s => s.type === 'inbound-rtp' && s.kind === 'video' && s.framesDecoded > 0);
  }, id);
  const receiver = await b.evaluate(async id => {
    const o = window.__office;
    const video = o.office.tvScreen.material.map.image;
    const stats = [...(await window.__voice.conns.get(id).pc.getStats()).values()];
    const inbound = stats.find(s => s.type === 'inbound-rtp' && s.kind === 'video');
    return { floor: o.store.floor, senderFloor: o.store.peers.get(id).floor,
      width: video.videoWidth, height: video.videoHeight, bytesReceived: inbound?.bytesReceived,
      framesDecoded: inbound?.framesDecoded, scale: devicePixelRatio };
  }, id);
  assert.equal(receiver.floor, receiver.senderFloor);
  assert.ok(receiver.bytesReceived > 0 && receiver.framesDecoded > 0);
  assert.equal(receiver.scale, 2);
  log.push({ sharing: true, host, receiver });
  await desktopShot(`${out}/桌面-共享中.png`);
  // Only the camera is positioned through the debug entry; the wall's video is the received stream.
  await b.evaluate(() => {
    const o = window.__office;
    const at = o.office.tvScreen.getWorldPosition(o.camera.position.clone());
    o.player.view = 'first';
    o.player.pos.set(at.x - 8, 0, at.z);
    o.player.camYaw = -Math.PI / 2;
    o.player.lookPitch = Math.atan2(at.y - 1.4, 8);
  });
  await b.waitForFunction(() => Math.abs(window.__office.camera.rotation.y + Math.PI / 2) < 0.01);
  await b.screenshot({ path: `${out}/桌面-接收乙墙上画框.png` });
  await a.locator('[data-action=share]').click();
  await b.waitForFunction(() => window.__voice.remoteScreens().size === 0);
  log.push({ stopped: true });
  await app.evaluate(() => globalThis.screenTestStatus('denied'));
  await a.locator('button.dock-menu').click();
  await a.getByRole('menuitem', { name: /^(共享屏幕|Share screen)$/ }).click();
  const denied = a.getByRole('dialog', { name: /^(屏幕录制权限|Screen recording permission)$/ });
  await denied.waitFor();
  await desktopShot(`${out}/桌面-缺权限.png`);
  await desktopShot(`${out}/桌面-缺权限-放大.png`, denied);
  await denied.getByRole('button', { name: /^(打开系统设置|Open System Settings)$/ }).click();
  const opened = await app.evaluate(() => globalThis.screenTestOpened);
  assert.equal(opened, 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture');
  assert.equal(await a.evaluate(() => window.__voice.sharing), false);
  await a.keyboard.press('Escape');
  await denied.waitFor({ state: 'hidden' });
  await a.waitForFunction(() => window.__office.player.enabled);
  log.push({ denied: true, settingsURL: opened, actualSettingsOpened: false });
} catch (error) {
  const failure = log.find(entry => entry.failed)?.failed;
  if (!process.env.SCREEN_TEST_ENTRY || !failure) throw error;
  assert.equal(failure.sharing, false);
  assert.equal(failure.error?.name, 'NotAllowedError');
  assert.match(failure.error?.message ?? '', /Permission denied/);
  log.push({ expectedOldFailure: error.message });
} finally {
  await app?.close();
  await browser.close();
  await rm(home, { recursive: true, force: true });
  await writeFile(`${out}/桌面结果.json`, JSON.stringify({ simulated: 'OS status and chooser; chosen source is the office frame, not a real screen; actual main, preload, permissions and WebRTC; unrelated Linear board blocked; camera positioned through debug entry', log }, null, 2));
}
console.log(JSON.stringify(log));
// Keep the old/new comparison in the same queued slot, with independent application profiles.
if (process.env.SCREEN_TEST_ENTRY) {
  const env = { ...process.env }; delete env.SCREEN_TEST_ENTRY;
  const child = spawn(process.execPath, [import.meta.filename, base, path.join(out, '修复后对照')], { env, stdio: 'inherit' });
  const code = await new Promise(resolve => child.once('exit', resolve));
  if (code !== 0) process.exitCode = 1;
}
