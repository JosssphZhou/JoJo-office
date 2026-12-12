// Isolated offices only. Chromium's fake display replaces the selected window; signaling,
// WebRTC, the menu and the wall texture are real. No device emulation: scale comes from a flag.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
const [base, out] = process.argv.slice(2);
if (!base || !out || !['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('Use an isolated local office');
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true, channel: 'chromium', args: [
  '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream',
  '--auto-select-desktop-capture-source=Entire screen', '--force-device-scale-factor=2',
  '--window-size=1440,1000',
  '--autoplay-policy=no-user-gesture-required',
] });
const log = [];
async function enter(name) {
  const context = await browser.newContext({ viewport: null, locale: 'zh-CN' });
  // Keep this capture fixture away from the real whiteboard's credential lookup.
  await context.route('**/linear/board?*', route => route.fulfill({ json: { sample: true } }));
  await context.addInitScript(name => {
    localStorage.setItem('agent-office.profile', JSON.stringify({ name, color: '#4f86f7', look: { skin: 2, hair: 1, style: 0 } }));
    localStorage.setItem('agent-office.settings', JSON.stringify({ muted: true, notify: false, graphics: 'low' }));
  }, name);
  const page = await context.newPage();
  page.on('pageerror', e => log.push({ error: e.message }));
  page.on('console', m => { if (['error', 'warning'].includes(m.type())) log.push({ console: m.text() }); });
  await page.goto(base);
  if (new URL(page.url()).pathname === '/login') {
    await page.locator('#password').fill('screen-share-test');
    await page.locator('button[type=submit]').click();
  }
  await page.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'), null, { timeout: 60000 });
  // A fresh native office may open its floor chooser on arrival. Close it through the real key path.
  await page.keyboard.press('Escape');
  return page;
}
const menu = async page => {
  await page.locator('button.dock-menu').click();
  await page.locator('.hud-menu').evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)));
};
try {
  const a = await enter('共享甲');
  const b = await enter('观看乙');
  await a.waitForFunction(() => window.__office.store.peers.size === 2);
  await menu(a);
  await a.screenshot({ path: `${out}/甲-发起菜单.png` });
  await a.getByRole('menuitem', { name: '共享屏幕', exact: true }).click();
  await a.waitForFunction(() => window.__voice.sharing, null, { timeout: 15000 });
  assert.equal(await a.locator('#shares .share-thumb').count(), 0, 'your own screen is not a remote thumbnail in Chinese');
  const id = await a.evaluate(() => window.__office.store.you);
  await b.waitForFunction(id => window.__voice.remoteScreens().has(id), id, { timeout: 20000 });
  await b.waitForFunction(() => window.__office.office.tvScreen.material.map?.isVideoTexture
    && window.__office.office.tvScreen.material.map.image.videoWidth > 0, null, { timeout: 20000 });
  const facts = await b.evaluate(async id => {
    const o = window.__office;
    const video = o.office.tvScreen.material.map.image;
    const stats = [...(await window.__voice.conns.get(id).pc.getStats()).values()];
    const inbound = stats.find(s => s.type === 'inbound-rtp' && s.kind === 'video');
    return { floor: o.store.floor, senderFloor: o.store.peers.get(id).floor,
      width: video.videoWidth, height: video.videoHeight, bytesReceived: inbound?.bytesReceived,
      framesDecoded: inbound?.framesDecoded, scale: devicePixelRatio,
      viewport: [innerWidth, innerHeight] };
  }, id);
  assert.equal(facts.floor, facts.senderFloor);
  assert.ok(facts.framesDecoded > 0 && facts.bytesReceived > 0);
  assert.equal(facts.scale, 2);
  log.push({ received: facts });
  await a.screenshot({ path: `${out}/甲-共享中.png` });
  // Frame the actual wall screen for a readable picture, without changing its stream or texture.
  await b.evaluate(() => {
    const o = window.__office;
    const at = o.office.tvScreen.getWorldPosition(o.camera.position.clone());
    o.player.view = 'first';
    o.player.pos.set(at.x - 8, 0, at.z);
    o.player.camYaw = -Math.PI / 2;
    o.player.lookPitch = Math.atan2(at.y - 1.4, 8);
  });
  await b.waitForFunction(() => Math.abs(window.__office.camera.rotation.y + Math.PI / 2) < 0.01);
  await b.screenshot({ path: `${out}/乙-墙上画框.png` });
  await a.locator('[data-action=share]').click();
  await b.waitForFunction(() => window.__voice.remoteScreens().size === 0);
  log.push({ stopped: true });
  // Failure path: mimic only the desktop OS permission response; use the actual menu and dialog.
  if (process.env.CHECK_PERMISSION_UI === '1') {
    await a.evaluate(() => { window.officeScreenCapture = {
      status: async () => 'denied', openSettings: async () => { window.__settingsOpened = true; },
    }; });
    await menu(a);
    await a.getByRole('menuitem', { name: '共享屏幕', exact: true }).click();
    const dialog = a.getByRole('dialog', { name: '屏幕录制权限' });
    await dialog.waitFor();
    await a.screenshot({ path: `${out}/缺权限-提示与设置按钮.png` });
    await dialog.screenshot({ path: `${out}/缺权限-放大.png` });
    await dialog.getByRole('button', { name: '打开系统设置', exact: true }).click();
    assert.equal(await a.evaluate(() => window.__settingsOpened), true);
    await dialog.getByRole('button', { name: '关闭', exact: true }).click();
    await a.waitForFunction(() => window.__office.player.enabled);
    assert.equal(await a.evaluate(() => window.__voice.sharing), false);
    log.push({ denied: 'dialog and settings action verified; OS response simulated' });
  }
} finally {
  await writeFile(`${out}/浏览器结果.json`, JSON.stringify({ base, simulated: 'Chromium fake display; separate test members', log }, null, 2));
  await browser.close();
}
console.log(JSON.stringify(log));
