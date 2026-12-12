// 快递员 end to end, in ordinary Chromium against a disposable local office started with AGENT_OFFICE_DORAEMON=1
// (and, for the time machine, AGENT_OFFICE_TIMELAPSE_DIR). It walks the path a person takes: into the
// office, over to him, E for the pocket, the Anywhere Door to another floor, then the time machine, and
// screenshots each step. Nothing is sent to any pane: the only messages are the office's own (moving, floors).
//
//   node tests/browser/doraemon.mjs http://127.0.0.1:4715 <out dir> [phase]
//
// phase: `look` (his look, his four acts and the overview), `pocket` (E, ✕ and Esc, the door, the time
// machine) or both when left out. The time machine screenshot says whatever the folder holds: run it once
// with an empty folder (「今天的回放还没生成」) and once with today's timelapse in it.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';

const [base, out, phase = 'all'] = process.argv.slice(2);
if (!base || !out || !['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('usage: doraemon.mjs <local office url> <out dir> [look|pocket|timemachine]');
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true, args: ['--use-angle=metal', '--autoplay-policy=no-user-gesture-required'] });
const errors = [];
const log = (...a) => console.log(...a);

async function office(view = 'third', query = '') {
  const context = await browser.newContext({ locale: 'zh-CN', viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  await context.addInitScript((view) => {
    localStorage.setItem('agent-office.profile', JSON.stringify({ name: 'Demo Boss', color: '#4f86f7', look: { skin: 4, hair: 2, style: 0 } }));
    localStorage.setItem('agent-office.settings', JSON.stringify({ muted: true, needsYouSound: 'off', notify: false, view }));
    localStorage.setItem('agent-office.view-default', 'third');
  }, view);
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/WebSocket|favicon|Failed to load resource/.test(m.text()) && errors.push(m.text()));
  await page.goto(`${base}/${query}`);
  await page.waitForFunction(() => window.__office?.net.up && window.__office.store.floor && !document.querySelector('#loading:not(.hidden)'));
  const close = page.locator('.elevator .close');
  if (await close.isVisible().catch(() => false)) await close.click();
  if (!query.includes('overview')) await page.waitForFunction(() => window.__doraemon && window.__doraemon.shown.placed);
  return page;
}

/** Stands you `dist` meters from him, `side` radians round from the way he faces, and `lat` meters to the side, looking his way. */
async function standBy(page, dist, side = 0, lat = 0, turn = 0) {
  await page.evaluate(([dist, side, lat, turn]) => {
    const d = window.__doraemon;
    const o = window.__office;
    const a = d.shown.heading + side;
    const x = d.shown.x + Math.sin(a) * dist + Math.cos(a) * lat;
    const z = d.shown.z + Math.cos(a) * dist - Math.sin(a) * lat;
    o.player.pos.set(x, 0, z);
    o.player.camYaw = Math.atan2(d.shown.x - x, d.shown.z - z) - Math.PI + turn;
    o.player.facing = Math.atan2(d.shown.x - x, d.shown.z - z);
    o.player.lookPitch = -0.12;
  }, [dist, side, lat, turn]);
  await page.waitForTimeout(700);
}

const shot = (page, name) => page.screenshot({ path: `${out}/${name}.png` });

if (phase === 'all' || phase === 'look') {
  // His look, full length from the front (first person, nothing in the way), and in the game's default third-person view.
  const page = await office('first');
  // The prompt to click for the mouse sits in the middle of the screen in a headless browser, over his face.
  await page.addStyleTag({ content: '.look-hint { display: none !important; }' });
  await page.evaluate(() => window.__doraemon.pin('stand', 0));
  await page.waitForTimeout(800);
  await standBy(page, 2.6);
  await shot(page, '01-全身正面');
  for (const act of ['walk', 'sit', 'sleep', 'eat']) {
    await page.evaluate((act) => window.__doraemon.pin(act, 0), act);
    await page.waitForTimeout(act === 'eat' ? 1700 : 600);
    await standBy(page, act === 'sleep' ? 3 : 2.4, act === 'sleep' ? 0.5 : 0);
    if (act === 'sleep') await page.evaluate(() => (window.__office.player.lookPitch = -0.45));
    await page.waitForTimeout(150);
    await shot(page, `04-动作-${act}`);
  }
  await page.evaluate(() => window.__doraemon.pin(null));
  await page.close();

  const tp = await office('third');
  await tp.evaluate(() => window.__doraemon.pin('stand', 0));
  // Turned a little off him, so he stands beside you on the screen rather than behind your back.
  await standBy(tp, 3.2, 0.3, 0, 0.32);
  await shot(tp, '02-第三人称默认镜头');
  await tp.close();

  const top = await office('third', '?overview');
  await top.waitForTimeout(2500);
  await shot(top, '03-俯视总览');
  await top.close();
}

if (phase === 'all' || phase === 'pocket') {
  const page = await office('first');
  await page.evaluate(() => window.__doraemon.pin('stand', 0));
  await page.waitForTimeout(800);
  await standBy(page, 2.6);
  // The hint bar names him, and E opens the pocket.
  await page.waitForFunction(() => document.querySelector('#hint')?.textContent?.includes('快递员'));
  await shot(page, '05-走到面前');
  await page.keyboard.press('KeyE');
  await page.waitForSelector('.doraemon-pocket');
  await page.waitForTimeout(700);
  await shot(page, '06-四次元口袋');

  // Esc closes it and gives you the game back: no window, the controls on, the canvas has the keyboard, the
  // hint bar up. (A headless browser can't hold the mouse, so taking it back is the office's own focus.ts, not checked here.)
  const back = () => page.waitForFunction(() => !document.querySelector('.doraemon-pocket') && window.__office.player.enabled && document.activeElement?.tagName === 'CANVAS' && !document.querySelector('#hint').classList.contains('hidden'));
  await page.keyboard.press('Escape');
  await back();
  log('Esc: window gone, controls back, canvas focused');
  // ✕ does the same.
  await page.keyboard.press('KeyE');
  await page.waitForSelector('.doraemon-pocket');
  await page.locator('.doraemon-pocket .ui-close').click();
  await back();
  log('✕: window gone, controls back, canvas focused');

  // The time machine: whatever the folder holds (none today, or today's film playing).
  await page.keyboard.press('KeyE');
  await page.waitForSelector('.doraemon-pocket');
  await page.locator('[data-gadget="timemachine"]').click();
  await page.waitForFunction(() => document.querySelector('.pocket-video, .pocket-none, .pocket-empty'));
  const film = await page.locator('.pocket-video').count();
  if (film) {
    await page.waitForFunction(() => document.querySelector('.pocket-video').currentTime > 1.5, null, { timeout: 30000 });
    const t = await page.evaluate(() => ({ time: document.querySelector('.pocket-video').currentTime, w: document.querySelector('.pocket-video').videoWidth, src: document.querySelector('.pocket-video').currentSrc }));
    log('time machine playing', JSON.stringify(t));
    await shot(page, '09-时光机播放');
  } else {
    await page.waitForTimeout(600);
    const text = await page.locator('.doraemon-pocket .ui-body').innerText();
    assert.match(text, /今天的回放还没生成/);
    log('time machine:', text.replace(/\n+/g, ' / '));
    await shot(page, '08-时光机没有视频');
  }
  await page.keyboard.press('Escape');
  await back();

  // The memory bread: the newest explainer video, or (with the projector off here) a word that there is none.
  await page.keyboard.press('KeyE');
  await page.waitForSelector('.doraemon-pocket');
  await page.locator('[data-gadget="bread"]').click();
  await page.waitForFunction(() => document.querySelector('.doraemon-pocket .pocket-video, .doraemon-pocket .pocket-empty'));
  log('memory bread:', (await page.locator('.doraemon-pocket .ui-body').innerText()).replace(/\n+/g, ' / '));
  await page.keyboard.press('Escape');
  await back();

  // The bamboo copter: Space takes you up, letting go lets you down.
  await page.keyboard.press('KeyE');
  await page.waitForSelector('.doraemon-pocket');
  await page.locator('[data-gadget="copter"]').click();
  await back();
  await page.keyboard.down('Space');
  await page.waitForFunction(() => window.__office.player.pos.y > 1.5);
  await page.keyboard.up('Space');
  await page.waitForTimeout(300);
  log('bamboo copter: up to', (await page.evaluate(() => window.__office.player.pos.y)).toFixed(2), 'm');
  await shot(page, '11-竹蜻蜓');
  await page.waitForFunction(() => window.__office.player.grounded, null, { timeout: 15000 });
  log('bamboo copter: let down onto the floor');
  await page.evaluate(() => window.__doraemon.land());
  await standBy(page, 2.6);

  // The Anywhere Door: pick a floor, the door stands up and opens, and you're on that floor.
  await page.keyboard.press('KeyE');
  await page.waitForSelector('.doraemon-pocket');
  await page.locator('[data-gadget="door"]').click();
  await page.waitForSelector('.pocket-floor');
  await page.waitForTimeout(600);
  await shot(page, '07a-任意门选楼层');
  const before = await page.evaluate(() => window.__office.store.floor);
  const target = await page.locator('.pocket-floor').first().getAttribute('data-floor');
  const name = await page.locator('.pocket-floor .pocket-floor-name').first().innerText();
  await page.locator('.pocket-floor').first().click();
  await page.waitForTimeout(1050);
  await shot(page, '07b-任意门打开');
  await page.waitForFunction((t) => window.__office.store.floor === t, target);
  await page.waitForTimeout(1500);
  await shot(page, '07c-任意门到达');
  log(`door: ${before} -> ${await page.evaluate(() => window.__office.store.floor)} (${name})`);
  await page.close();
}

await browser.close();
if (errors.length) console.log('page errors:\n' + errors.join('\n'));
