// Headless evidence for the boss's computer playing the web version of Balatro (a disposable local office on
// 127.0.0.1:4751 started with AGENT_OFFICE_BOSS_OFFICE=1; it never sends anything to a pane):
//
//   node tests/browser/boss-web-balatro.mjs http://127.0.0.1:4751 <out> [password]
//
// It walks up to the loft's desk in third person (the boss's chair is what you stand at: J leads its hint, no
// Minesweeper), sits in the chair and gets up, looks at the monitor in first person (the hint is J and nothing else),
// presses J, waits for the title screen, and checks the game fits its frame whole at 16:9 with one canvas pixel per
// device pixel. It clicks where the game drew PLAY, the new run's PLAY and the small blind's Select, up to the card
// table, resizes the browser window to 1100x800 and 1920x1080 and checks the fit again, and closes the window with
// ⌘Esc (the game stays, hidden). The browser runs on the GPU at a device scale factor of 2 (DPR), sized with
// --window-size so the scale factor is real rather than emulated. With no web build on the office it checks the failure path instead: the hints have
// no J, J opens nothing, and the monitor's hint says the web version isn't built here.
import { chromium } from 'playwright-core';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const [base, out, password = 'test'] = process.argv.slice(2);
if (!base || !out || !['4751', '4752', '4767'].includes(new URL(base).port) || new URL(base).hostname !== '127.0.0.1') throw new Error('Use a test office on 127.0.0.1:4751, 4752 or 4767');
const DPR = Number(process.env.DPR ?? 2);
await mkdir(out, { recursive: true });

const log = [];
const note = (what, value) => { log.push({ what, value }); console.log(JSON.stringify({ what, value })); };
const errors = [];

/** A browser whose page is `w` x `h` CSS pixels: --window-size counts the window's frame too, so it is measured and corrected once. */
async function open(w, h) {
  let browser, page, extra = 0;
  for (let i = 0; i < 2; i++) {
    browser = await chromium.launch({ headless: true, channel: 'chromium', args: ['--use-gl=angle', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', `--force-device-scale-factor=${DPR}`, `--window-size=${w},${h + extra}`] });
    const context = await browser.newContext({ viewport: null });
    await context.addInitScript(() => {
      if (!localStorage.getItem('agent-office.profile')) localStorage.setItem('agent-office.profile', JSON.stringify({ name: '老板', color: '#4f86f7', look: { skin: 2, hair: 1, style: 0 } }));
    });
    await context.request.post(`${base}/api/login`, { data: { password } });
    page = await context.newPage();
    const inner = await page.evaluate(() => [innerWidth, innerHeight]);
    if (inner[1] === h || i === 1) break;
    extra = h - inner[1];
    await browser.close();
  }
  return { browser, page };
}

/** Resizes the browser window so its page is `w` x `h`. */
async function resize(page, w, h) {
  const cdp = await page.context().newCDPSession(page);
  const { windowId } = await cdp.send('Browser.getWindowForTarget');
  for (let i = 0, dh = 0, dw = 0; i < 3; i++) {
    await cdp.send('Browser.setWindowBounds', { windowId, bounds: { width: w + dw, height: h + dh } });
    await page.waitForTimeout(300);
    const [iw, ih] = await page.evaluate(() => [innerWidth, innerHeight]);
    if (iw === w && ih === h) return;
    dw += w - iw;
    dh += h - ih;
  }
}

/** Where the game's canvas sits in the office's window, and whether it is whole, 16:9, centred and sharp. */
async function fit(page) {
  return page.evaluate(() => {
    const frame = document.querySelector('.balatro-frame');
    const c = frame.contentDocument.getElementById('canvas');
    const f = frame.getBoundingClientRect();
    const r = c.getBoundingClientRect();
    const dpr = frame.contentWindow.devicePixelRatio;
    return {
      page: [innerWidth, innerHeight],
      dpr,
      frame: [f.width, f.height],
      box: [r.left, r.top, r.width, r.height],
      pixels: [c.width, c.height],
      inside: r.left >= 0 && r.top >= 0 && r.right <= f.width + 0.5 && r.bottom <= f.height + 0.5,
      ratio: r.width / r.height,
      fills: Math.abs(r.width - f.width) <= 1 || Math.abs(r.height - f.height) <= 1,
      sharp: Math.abs(c.width - r.width * dpr) <= 2 && Math.abs(c.height - r.height * dpr) <= 2,
    };
  });
}

function checkFit(f, what) {
  note(what, f);
  assert.ok(f.inside, `${what}: the whole canvas is inside the frame`);
  assert.ok(Math.abs(f.ratio - 16 / 9) < 0.01, `${what}: 16:9`);
  assert.ok(f.fills, `${what}: as big as the frame allows`);
  assert.ok(f.sharp, `${what}: one canvas pixel per device pixel`);
  assert.equal(f.dpr, DPR, `${what}: the real device scale factor`);
}

const { browser, page } = await open(1440, 900);
page.setDefaultTimeout(20000);
page.on('pageerror', (e) => errors.push(e.message));
const shot = (name) => page.screenshot({ path: `${out}/${name}.png` });
const frames = async (n = 6) => {
  const f = await page.evaluate(() => window.__office.renderer.info.render.frame);
  await page.waitForFunction(({ f, n }) => window.__office.renderer.info.render.frame > f + n, { f, n });
};
const hint = () => page.evaluate(() => (document.querySelector('#hint')?.classList.contains('hidden') ? '(hidden)' : document.querySelector('#hint')?.textContent));
const stand = async (x, z, y, yaw = null) => {
  await page.evaluate(({ x, z, y, yaw }) => { const p = window.__office.player; p.stand(); p.clearKeys(); p.pos.set(x, y, z); p.vy = 0; p.camYaw = yaw ?? window.__bossOffice.desk.screen.parent.rotation.y; p.camPitch = 0.35; p.camDist = 3.2; p.updateCamera(true); }, { x, z, y, yaw });
  await frames(12);
};
async function main() {
  await page.goto(base);
  await page.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'), null, { timeout: 60000 });
  if (await page.locator('.elevator .close').isVisible()) await page.locator('.elevator .close').click();
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__office.player.enabled);
  const ready = await page.evaluate(async () => (await (await fetch('/boss/balatro-web/status')).json()).ready);
  note('web build ready', ready);
  if (ready) await page.waitForFunction(() => window.__bossOffice.web.ready(), null, { timeout: 70000 });
  const desk = await page.evaluate(() => { const i = window.__office.office.interactables.find((i) => i.kind === 'bossoffice'); return { x: i.x, y: i.y, z: i.z }; });

  // Walking up to the boss's desk in third person, the chair in front of it is what you stand at: its hint leads
  // with the computer's J, and has no Minesweeper.
  const seat = await page.evaluate(() => { const i = window.__office.office.interactables.find((i) => i.kind === 'seat' && i.seatId === 'boss-chair'); return { x: i.x, y: i.y, z: i.z }; });
  note('computer and chair', { desk, seat });
  await stand(seat.x, seat.z, seat.y);
  const byChair = await hint();
  note('hint walking up, third person', byChair);
  await shot('走近老板桌-第三人称');
  if (!ready) {
    // The failure path: no web build here.
    assert.ok(!/J/.test(byChair), 'no J without a web build');
    await page.keyboard.press('KeyJ');
    await page.waitForTimeout(1500);
    assert.equal(await page.locator('.balatro-window').count(), 0, 'J opens nothing');
    note('J without a web build', 'no window');
  } else {
    assert.ok(!/扫雷/.test(byChair), 'no Minesweeper by the chair');
    assert.match(byChair, /J小丑牌/);
  }

  // Sitting in the boss's chair: J and getting up, no Minesweeper.
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => window.__office.player.seat?.seatId === 'boss-chair');
  await frames(12);
  const inChair = await hint();
  note('hint in the chair', inChair);
  assert.ok(!/扫雷/.test(inChair), 'no Minesweeper in the chair');
  await shot('坐在老板椅上');
  await page.keyboard.down('KeyW');
  await page.waitForFunction(() => !window.__office.player.seat);
  await page.keyboard.up('KeyW');

  // In first person (Settings has the switch), beside the chair looking at the desk and its monitor: the hint is J
  // and nothing else.
  await stand(seat.x, seat.z, seat.y);
  await page.keyboard.press('Tab');
  await page.getByRole('menuitem', { name: /设置/ }).press('Enter');
  await page.getByRole('radio', { name: /第一人称/ }).press('Enter');
  await page.locator('.settings .close').press('Enter');
  await page.waitForFunction(() => window.__office.player.locked);
  await page.evaluate(() => { const p = window.__office.player; p.lookPitch = -0.35; p.updateCamera(true); });
  await frames(12);
  const atDesk = await hint();
  note('hint at the monitor, first person', atDesk);
  await shot('走近提示');
  if (!ready) {
    assert.match(atDesk, /这台电脑还没做网页版小丑牌/);
    return;
  }
  assert.equal(atDesk, 'J小丑牌');

  // J opens the game; it is whole in its frame once it is on the title screen.
  await page.keyboard.press('KeyJ');
  await page.waitForSelector('.balatro-window');
  // Loading: a bar on black, and no words anywhere in the window but the game's own.
  await page.waitForTimeout(2500);
  note('words in the window while loading', await page.locator('.balatro-window').innerText());
  await shot('加载中-1440x900');
  await page.waitForFunction(() => document.querySelector('.balatro-frame')?.contentDocument?.getElementById('loadingCanvas')?.style.display === 'none', null, { timeout: 120000 });
  assert.equal((await page.locator('.balatro-window').innerText()).replace('✕', '').replace('退出', '').trim(), '', 'no words in the window but Quit and the ✕');
  // The title screen's buttons take clicks once its intro is over.
  await page.waitForTimeout(20000);
  checkFit(await fit(page), '1440x900');
  await shot('网页版-1440x900');

  // PLAY, where the game drew it (29% across and 85% down its canvas): the mouse lands on it, and the new run's
  // screen opens.
  /** Clicks the game at (`fx`, `fy`), as fractions of its canvas, and waits for it to answer. */
  const tap = async (fx, fy, wait = 3000) => {
    const box = (await fit(page)).box;
    const frameBox = await page.locator('.balatro-frame').boundingBox();
    await page.mouse.move(frameBox.x + box[0] + box[2] * fx, frameBox.y + box[1] + box[3] * fy, { steps: 5 });
    await page.waitForTimeout(400);
    await page.mouse.down();
    await page.waitForTimeout(120);
    await page.mouse.up();
    await page.waitForTimeout(wait);
  };
  await tap(0.29, 0.855);
  await shot('点开始之后-1440x900');
  // The new run's PLAY, in the middle near the bottom.
  await tap(0.5, 0.77, 5000);
  await shot('选盲注-1440x900');
  // The small blind's Select: the card table, with the hand dealt and its buttons.
  await tap(0.347, 0.35, 6000);
  checkFit(await fit(page), '1440x900 card table');
  await shot('牌桌-1440x900');

  for (const [w, h] of [[1100, 800], [1920, 1080]]) {
    await resize(page, w, h);
    await page.waitForTimeout(2500);
    checkFit(await fit(page), `${w}x${h}`);
    await shot(`牌桌-${w}x${h}`);
  }

  // ⌘Esc closes it (the game frame has the keyboard), and you are back in the loft looking around. The game stays,
  // hidden and asleep, for the next J (boss-balatro-keep.mjs follows it further).
  await page.locator('.balatro-frame').click({ position: { x: 5, y: 5 } }).catch(() => {});
  await page.keyboard.press('Meta+Escape');
  await page.waitForSelector('.balatro-window', { state: 'hidden' });
  assert.equal(await page.locator('.balatro-frame').count(), 1, 'the game is kept');
  await frames(12);
  const after = await page.evaluate(() => ({ locked: window.__office.player.locked, enabled: window.__office.player.enabled, pointerLock: !!document.pointerLockElement, y: window.__office.player.pos.y }));
  note('after ⌘Esc', after);
  note('hint after ⌘Esc', await hint());
  await shot('退出回到阁楼');
}
try {
  await main();
} catch (e) {
  note('failure', String(e));
  await shot('failure').catch(() => {});
  process.exitCode = 1;
} finally {
  note('page errors', errors);
  await writeFile(`${out}/log.json`, JSON.stringify(log, null, 2));
  await browser.close();
}
