// The live terminal's canvas on a high-density screen: a staff card's terminal and a window's terminal on
// a 2× desktop are drawn at twice their CSS size, as Ghostty draws on a Retina screen, and a phone's card
// shows its screen, never a black box. Run it against the simulated herdr office, whose panes all show one
// simulated screen and read or write no real pane:
//   node --import tsx tests/browser/fake-herdr-office.ts /tmp/roster.json 4746 &
//   node tests/browser/terminal-hidpi.mjs http://127.0.0.1:4746 <evidence dir> [runs]
// (the roster is a list like [{"name":"dev-a","status":"working"}]).
// The desktop browser runs at a real pixel ratio of 2 (--force-device-scale-factor), as a Retina Mac does.
// A context's deviceScaleFactor alone is Chromium's device emulation, which reports the device-pixel box
// (ResizeObserver's devicePixelContentBoxSize, which xterm's GPU renderer sizes its canvas by) in CSS
// pixels while devicePixelRatio says 2: there the canvas shrinks to 1× and the text blurs on any version
// of the office. EMULATED=1 runs the desktop that way, to see the check catch it.
import { chromium, devices } from 'playwright-core';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';

const [base, out, runs = '3'] = process.argv.slice(2);
if (!base || !out || !['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('Give a local office running the simulated herdr and a folder for the screenshots');
await mkdir(out, { recursive: true });
const launch = (args) => chromium.launch({ headless: true, args, ...(process.env.OFFICE_BROWSER ? { executablePath: process.env.OFFICE_BROWSER } : { channel: 'chromium' }) });
const browser = await launch(process.env.EMULATED ? [] : ['--force-device-scale-factor=2']);
// A phone is emulated (there is no real one here), in a browser of its own: the forced ratio would be the desktop's.
const phoneBrowser = await launch([]);
const results = { desktop: [], phone: [] };
const errors = [];
let current;

/** The terminal's canvas as drawn: its pixels against its size on the page, and what is on it. */
const measure = (page, where) => page.evaluate((sel) => {
  const view = document.querySelector(`${sel} .live-view`);
  // The GPU renderer's own canvas (xterm keeps a link layer and a hidden glyph atlas beside it).
  const canvas = [...view.querySelectorAll('.xterm-screen canvas:not(.xterm-link-layer)')].find((c) => c.getBoundingClientRect().width > 0);
  const box = canvas?.getBoundingClientRect();
  const rows = view.querySelectorAll('.xterm-rows > div');
  return {
    dpr: devicePixelRatio,
    renderer: view.dataset.renderer,
    canvas: canvas ? { pixels: [canvas.width, canvas.height], css: [Math.round(box.width * 100) / 100, Math.round(box.height * 100) / 100] } : null,
    ratio: canvas && box.width ? Math.round((canvas.width / box.width) * 100) / 100 : null,
    domRows: [...rows].filter((r) => r.textContent.trim()).length,
    text: view.screenText().split('\n').slice(0, 2).join(' | '),
  };
}, where);

/** How many pixels of a screenshot are lit (not the terminal's black): a drawn screen has text, a black box has none. */
const litPixels = (page, png) => page.evaluate(async (b64) => {
  const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
  const c = new OffscreenCanvas(bitmap.width, bitmap.height), g = c.getContext('2d');
  g.drawImage(bitmap, 0, 0);
  const px = g.getImageData(0, 0, c.width, c.height).data;
  let lit = 0;
  for (let i = 0; i < px.length; i += 4) if (px[i] + px[i + 1] + px[i + 2] > 120) lit++;
  return lit;
}, png.toString('base64'));

/** Where an employee's head is on the screen, to click (or tap) for their card. */
const headOf = (page, id) => page.evaluate((who) => {
  const o = window.__office, v = o.workerViews.get(who);
  o.camera.updateMatrixWorld(); o.scene.updateMatrixWorld(true);
  const p = v.model.root.getWorldPosition(v.model.root.position.clone());
  p.y += 0.7; p.project(o.camera);
  const r = document.querySelector('canvas').getBoundingClientRect();
  return { x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height };
}, id);

const ready = async (page) => {
  await page.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading') && window.__office.store.floors.length, null, { timeout: 90000 });
  const floor = await page.evaluate(() => [...window.__office.store.floors].sort((a, b) => b.workers - a.workers)[0]?.id);
  await page.evaluate((f) => window.__office.net.send({ t: 'floor.go', floor: f }), floor);
  await page.waitForFunction((f) => window.__office.store.floor === f && window.__office.workerViews.size > 0 && window.__office.arrivals.walkers.length === 0, floor, { timeout: 60000 });
  await page.waitForTimeout(1500);
  return page.evaluate(() => [...window.__office.workerViews.keys()][0]);
};

/** A fresh 2× desktop page: nothing loaded yet, as when the office is first opened. */
const desktopPage = async () => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, locale: 'zh-CN' });
  await context.addInitScript(() => {
    localStorage.setItem('agent-office.profile', JSON.stringify({ name: '高分屏', color: '#4f86f7', look: { skin: 2, hair: 1, style: 0 } }));
    localStorage.setItem('agent-office.settings', JSON.stringify({ muted: true, needsYouSound: 'off', notify: false, view: 'third' }));
  });
  const page = current = await context.newPage();
  page.setDefaultTimeout(30000);
  page.on('pageerror', (e) => errors.push(`desktop: ${e}`));
  return page;
};

try {
  for (let run = 1; run <= Number(runs); run++) {
    // ---- A 2× desktop: the window E opens at the desk, then the card's terminal and its 打开终端 ------
    let page = await desktopPage();
    // Walking up to the desk and pressing E opens the pane's window, on a page that has opened no terminal yet.
    await page.goto(`${base}/`);
    const at = await ready(page);
    await page.evaluate((who) => {
      const o = window.__office, d = o.plan().byId.get(o.store.workers.get(who).deskId);
      o.player.pos.set(d.x + Math.sin(d.rotY) * 2.4, 0, d.z + Math.cos(d.rotY) * 2.4);
      o.player.camYaw = d.rotY; o.player.lookPitch = -0.2; o.player.camDist = 4; o.player.camPitch = 0.35;
    }, at);
    await page.waitForTimeout(800);
    await page.keyboard.press('e');
    await page.locator('.live-terminal .live-view[data-ready="true"]').waitFor();
    await page.waitForTimeout(1200);
    const desk = await measure(page, '.live-terminal');
    desk.lit = await litPixels(page, await page.locator('.live-terminal .xterm-screen').screenshot({ path: `${out}/桌面2倍-按E打开的全屏终端-${run}.png` }));
    await page.context().close();
    page = await desktopPage();
    await page.goto(`${base}/?overview`);
    const id = await ready(page);
    // From above, a click on an employee opens the card, and a click on his laptop the pane's own window.
    const head = await headOf(page, id);
    await page.mouse.click(head.x, head.y);
    await page.locator('.staff-card .live-view[data-ready="true"]').waitFor();
    await page.waitForTimeout(1200);
    const card = await measure(page, '.staff-card');
    card.lit = await litPixels(page, await page.locator('.staff-card .xterm-screen').screenshot({ path: `${out}/桌面2倍-卡片终端-${run}.png` }));
    if (run === 1) await page.screenshot({ path: `${out}/桌面2倍-卡片整页.png` });
    // The card has no way to the window any more: closed by its ✕, and the desk's laptop clicked instead.
    await page.locator('.staff-card .close').click();
    await page.locator('.staff-card').waitFor({ state: 'detached' });
    await page.evaluate(() => window.__office.player.unlock?.());
    const screen = await page.evaluate(id => {
      const o = window.__office, l = o.workerViews.get(id).laptop.root, p = l.getWorldPosition(l.position.clone());
      o.camera.updateMatrixWorld(); p.y += .15; p.project(o.camera);
      const r = document.querySelector('canvas').getBoundingClientRect();
      return { x: r.left + (p.x + 1) / 2 * r.width, y: r.top + (1 - p.y) / 2 * r.height };
    }, id);
    await page.mouse.click(screen.x, screen.y);
    await page.locator('.live-terminal .live-view[data-ready="true"]').waitFor();
    await page.waitForTimeout(1200);
    const window_ = await measure(page, '.live-terminal');
    window_.lit = await litPixels(page, await page.locator('.live-terminal .xterm-screen').screenshot({ path: `${out}/桌面2倍-全屏终端-${run}.png` }));
    results.desktop.push({ run, card, window: window_, desk });
    await page.context().close();

    // ---- A phone: the card from above ---------------------------------------------------------------
    const phoneContext = await phoneBrowser.newContext({ ...devices['iPhone 14'], locale: 'zh-CN' });
    await phoneContext.addInitScript(() => {
      localStorage.setItem('agent-office.profile', JSON.stringify({ name: '手机', color: '#4f86f7', look: { skin: 2, hair: 1, style: 0 } }));
      localStorage.setItem('agent-office.settings', JSON.stringify({ muted: true, needsYouSound: 'off', notify: false }));
    });
    const phone = current = await phoneContext.newPage();
    phone.setDefaultTimeout(30000);
    phone.on('pageerror', (e) => errors.push(`phone: ${e}`));
    await phone.goto(`${base}/?overview`);
    const pid = await ready(phone);
    const spot = await headOf(phone, pid);
    await phone.touchscreen.tap(spot.x, spot.y);
    await phone.locator('.staff-card .live-view[data-ready="true"]').waitFor();
    await phone.waitForTimeout(2000);
    const phoneCard = await measure(phone, '.staff-card');
    await phone.screenshot({ path: `${out}/手机-卡片终端-${run}.png` });
    phoneCard.lit = await litPixels(phone, await phone.locator('.staff-card .live-host').screenshot());
    results.phone.push({ run, card: phoneCard });
    await phoneContext.close();
  }
} catch (e) {
  await current?.screenshot({ path: `${out}/failed.png` }).catch(() => {});
  throw e;
} finally {
  await writeFile(`${out}/results.json`, JSON.stringify({ base, at: new Date().toISOString(), ...results, errors }, null, 2));
  await browser.close();
  await phoneBrowser.close();
}
console.log(JSON.stringify({ ...results, errors }, null, 1));

// The canvas follows the screen's pixel ratio: on the 2× desktop every canvas is twice its CSS size.
for (const { run, card, window: w, desk } of results.desktop) {
  for (const [name, m] of [['card', card], ['window', w], ['window opened at the desk', desk]]) {
    assert.equal(m.dpr, 2, `run ${run}: the page is on a 2× screen`);
    if (m.renderer === 'webgl') assert.ok(Math.abs(m.ratio - 2) < 0.05, `run ${run}: the ${name}'s canvas is drawn at 2× (it was ${m.ratio}×: ${m.canvas.pixels} for ${m.canvas.css})`);
    else assert.ok(m.domRows > 5, `run ${run}: the ${name}'s terminal shows its text`);
  }
}
// A phone's card shows the screen. (Its canvas size is not checked: the phone is emulated, see the top.)
for (const { run, card } of results.phone) {
  if (card.renderer !== 'webgl') assert.ok(card.domRows > 5, `run ${run}: the phone's card has its text`);
  assert.ok(card.lit > 500, `run ${run}: the phone's card is not black (${card.lit} lit pixels)`);
}
assert.deepEqual(errors, [], 'no page errors');
