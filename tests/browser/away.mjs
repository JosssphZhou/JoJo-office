// Headless evidence for the boss stepping away (features/away), on a disposable local office: the boss
// smoking on the balcony past the usual 90 seconds, the front door's three buttons (closed by ✕ and by
// Esc, straight back to mouse-look), the sign by the exit door with the boss gone, the bike gone from
// the garage, all seen from a second browser signed in as an employee; and with the office not keeping
// track (`off`), no way out at the door, no bike and no away.* sent.
//
//   OFFICE_TEST_PASSWORD=… node tests/browser/away.mjs http://127.0.0.1:4731 <out> [real|stand-in|off] [boss name]
//
// `real` needs the office started with AGENT_OFFICE_KING and AGENT_OFFICE_PRESENCE_FILE. `stand-in` is for
// an office without the server side yet: the page's away.* and smoke are answered here, in the pages, as
// the server would. `off` is an office started without them. It never sends anything to a pane.
import { chromium } from 'playwright-core';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const [base, out, mode = 'real', king = 'Demo Boss'] = process.argv.slice(2);
if (!base || !out || new URL(base).hostname !== '127.0.0.1' || new URL(base).port === '4610') throw new Error('Use a test office on 127.0.0.1, never the live one on 4610');
if (!['real', 'stand-in', 'off'].includes(mode)) throw new Error(`mode is real, stand-in or off, not ${mode}`);
await mkdir(out, { recursive: true });
// A real pixel ratio of 2 (--force-device-scale-factor), as a Retina Mac has, with the page told the same (as terminal-hidpi.mjs does).
const browser = await chromium.launch({ headless: true, channel: 'chromium', args: ['--force-device-scale-factor=2'] });
const log = [];
const note = (what, value) => {
  log.push({ what, value });
  console.log(JSON.stringify({ what, value }));
};
const errors = [];

/** A signed-in page as `name`, in the office, with its sends recorded (window.__sent). */
async function open(name, color) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, locale: 'zh-CN' });
  await context.addInitScript(({ name, color }) => {
    localStorage.setItem('agent-office.profile', JSON.stringify({ name, color, look: { skin: 2, hair: 1, style: 0 } }));
    localStorage.setItem('agent-office.language', 'zh-CN');
  }, { name, color });
  if (process.env.OFFICE_TEST_PASSWORD) await context.request.post(`${base}/api/login`, { data: { password: process.env.OFFICE_TEST_PASSWORD } });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  await page.goto(base);
  await page.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'));
  if (await page.locator('.elevator .close').isVisible().catch(() => false)) await page.locator('.elevator .close').click();
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__office.player.enabled);
  await page.evaluate(() => {
    const net = window.__office.net;
    const send = net.send.bind(net);
    window.__sent = [];
    net.send = (m) => {
      if (m.t.startsWith('away.') || m.t === 'act') window.__sent.push({ ...m, at: Date.now() });
      if (window.__standIn && (m.t.startsWith('away.') || (m.t === 'act' && m.smoke === true))) window.__standIn(m);
      send(m);
    };
  });
  return page;
}

const boss = await open(king, '#4f86f7');
const staff = await open('小林', '#e76f51');
const pages = [boss, staff];

// ---- The stand-in for the server's side (mode stand-in): the same answers the contract says it gives ----
const MIN = 60_000;
const LONG = { smoke: 10 * MIN, hour: 60 * MIN, halfday: 240 * MIN, ride: 180 * MIN };
let status = { state: 'here', since: Date.now(), until: null, source: 'office' };
const tell = (p, m) => p.evaluate((m) => { for (const h of window.__office.net.handlers) h(m); }, m);
async function say(next) {
  status = next;
  for (const p of pages) await tell(p, { t: 'away', name: king, status });
}
if (mode === 'stand-in') {
  await boss.exposeFunction('__standIn', async (m) => {
    const now = Date.now();
    if (m.t === 'act') return say({ state: 'smoke', since: now, until: now + LONG.smoke, source: 'office' });
    if (m.t === 'away.out') return say({ state: m.pick === 'ride' ? 'ride' : 'out', since: now, until: now + LONG[m.pick], source: 'office' });
    if (m.t === 'away.ride') return say({ state: 'ride', since: now, until: now + LONG.ride, source: 'office' });
    if (m.t === 'away.back' && status.state !== 'here') return say({ state: 'here', since: now, until: null, source: 'office' });
  });
  await say(status);
}

// ---- Moving about and looking ------------------------------------------------------------------------
const frames = async (page, n = 8) => {
  const f = await page.evaluate(() => window.__office.renderer.info.render.frame);
  await page.waitForFunction(({ f, n }) => window.__office.renderer.info.render.frame > f + n, { f, n });
};
/**
 * Stands `page`'s player at (x, y, z) facing `yaw` (π/2 is west), the camera `dist` behind and `pitch` above; or
 * with `look` (how far up), in first person, looking out of their own eyes.
 */
async function stand(page, { x, y = 0, z, yaw = 0, pitch = 0.25, dist = 5, look }) {
  await page.evaluate(({ x, y, z, yaw, pitch, dist, look }) => {
    const p = window.__office.player;
    p.stand();
    p.clearKeys();
    p.view = look === undefined ? 'third' : 'first';
    if (look !== undefined) p.lookPitch = look;
    p.pos.set(x, y, z);
    p.vy = 0;
    p.camYaw = yaw;
    p.camPitch = pitch;
    p.camDist = dist;
    p.updateCamera(true);
  }, { x, y, z, yaw, pitch, dist, look });
  await frames(page, 12);
}
const shot = (page, name) => page.screenshot({ path: `${out}/${name}.png` });
const hint = (page) => page.evaluate(() => (document.querySelector('#hint')?.classList.contains('hidden') ? '' : (document.querySelector('#hint')?.textContent ?? '')));
const sent = (page) => page.evaluate(() => window.__sent.filter((m) => m.t.startsWith('away.')).map((m) => m.t + (m.pick ? `:${m.pick}` : '')));
const awayState = (page) => page.evaluate(() => window.__office.store.away?.status.state ?? null);
const waitState = (page, s) => page.waitForFunction((s) => window.__office.store.away?.status.state === s, s, { timeout: 15000 });
/** Whether `page` sees the boss's figure (another browser's view of them). */
const bossShown = (page) => page.evaluate((king) => {
  const { store, remotes } = window.__office;
  for (const [id, r] of remotes) if (store.peers.get(id)?.name === king) return r.person.root.visible;
  return null;
}, king);
const bikeShown = (page) => page.evaluate(() => window.__office.office.away.bike.visible);
const signShown = (page) => page.evaluate(() => window.__office.office.away.sign.group.visible);
/** Lets the boss's last `away.back` and the moment after leaving pass, so the next touch counts. */
const settle = (ms) => boss.waitForTimeout(ms);

const BALCONY_ASH = { x: -8.2, z: 15.45 };
const DOOR = { x: -17.1, z: 6.5 };
const BIKE = { x: 5, y: -3.6, z: -11.1 };
/** Where the employee looks from: along the balcony at the ashtray, at the exit door from inside, and across the garage at the bike. */
const SEE_BALCONY = { x: -2, z: 15.2, yaw: Math.PI / 2, look: -0.05 };
const SEE_DOOR = { x: -13.8, z: 7, yaw: Math.PI / 2, look: 0 };
const SEE_GARAGE = { x: 4.6, y: -3.6, z: -7.5, yaw: 0, look: -0.15 };

try {
  if (mode === 'off') {
    // ---- Off: nothing at the door, no bike, the smoke break as always, and nothing away.* sent ----
    assert.equal(await awayState(boss), null, 'the office says nothing about the boss');
    await stand(boss, { ...DOOR, yaw: Math.PI / 2 });
    note('hint at the door, off', await hint(boss));
    await boss.keyboard.press('KeyE');
    await boss.waitForTimeout(800);
    assert.equal(await boss.locator('.away-out').count(), 0, 'no way out at the door');
    await stand(staff, SEE_GARAGE);
    assert.equal(await bikeShown(staff), false, 'no bike in the garage');
    await shot(staff, '6-off-garage-no-bike');
    await stand(boss, { ...BALCONY_ASH, yaw: Math.PI });
    await boss.keyboard.press('KeyE');
    await boss.waitForFunction(() => window.__sent.some((m) => m.t === 'act' && m.smoke === true));
    await stand(staff, SEE_DOOR);
    await shot(staff, '6b-off-door-no-sign');
    note('away.* sent with the office not keeping track', await sent(boss));
    assert.deepEqual(await sent(boss), []);
  } else {
    // ---- 1. A smoke on the balcony, past the usual 90 seconds ----------------------------------------
    await stand(boss, { ...BALCONY_ASH, yaw: Math.PI });
    note('hint at the ashtray', await hint(boss));
    await boss.keyboard.press('KeyE');
    await waitState(boss, 'smoke');
    await waitState(staff, 'smoke');
    note('boss state after E at the ashtray', await awayState(boss));
    await stand(staff, SEE_BALCONY);
    await boss.waitForTimeout(95_000);
    const lit = await staff.evaluate((king) => [...window.__office.store.peers.values()].find((p) => p.name === king)?.smoking ?? false, king);
    note('the boss still smoking after 95 s, as the employee sees it', lit);
    assert.equal(lit, true, 'the cigarette stays lit while the boss is away smoking');
    await shot(staff, '1-balcony-boss-smoking-95s');
    // Any key is back; a second one straight after isn't sent again. (Opening the page counts too, if the
    // office had the boss gone quiet, so count from here.)
    const before = (await sent(boss)).length;
    await boss.keyboard.press('KeyQ');
    await waitState(boss, 'here');
    await boss.keyboard.press('KeyQ');
    await boss.waitForTimeout(500);
    note('sent after two keys', await sent(boss));
    assert.deepEqual((await sent(boss)).slice(before), ['away.back'], 'away.back at most once in 30 s');

    // ---- 2. Out the front door: three buttons, ✕ and Esc each straight back to mouse-look ------------
    // In first person, where mouse-look is: a click on the scene takes the mouse.
    const locked = (page) => page.waitForFunction(() => !!document.pointerLockElement, null, { timeout: 5000 });
    await stand(boss, { ...DOOR, x: DOOR.x + 0.6, yaw: Math.PI / 2, look: 0 });
    await boss.mouse.click(640, 400);
    await locked(boss);
    note('hint at the door', await hint(boss));
    await boss.keyboard.press('KeyE');
    await boss.waitForSelector('.away-out');
    note('buttons', await boss.locator('.away-pick').allTextContents());
    // Past the window's pop, with the mouse off the buttons.
    await boss.mouse.move(40, 760);
    await boss.waitForTimeout(500);
    await shot(boss, '2-front-door-three-buttons');
    await boss.locator('.away-out .close').click();
    await boss.waitForSelector('.away-out', { state: 'detached' });
    await locked(boss);
    note('after ✕: playing again, mouse-look', await boss.evaluate(() => ({ enabled: window.__office.player.enabled, locked: !!document.pointerLockElement })));
    await boss.keyboard.press('KeyE');
    await boss.waitForSelector('.away-out');
    await boss.keyboard.press('Escape');
    await boss.waitForSelector('.away-out', { state: 'detached' });
    await locked(boss);
    note('after Esc: playing again, mouse-look', await boss.evaluate(() => ({ enabled: window.__office.player.enabled, locked: !!document.pointerLockElement })));
    // An employee at the door: nothing to open.
    await stand(staff, { ...DOOR, yaw: Math.PI / 2 });
    note('employee hint at the door', await hint(staff));
    await staff.keyboard.press('KeyE');
    await staff.waitForTimeout(800);
    assert.equal(await staff.locator('.away-out').count(), 0, 'an employee gets no way out');
    assert.deepEqual(await sent(staff), []);
    await stand(staff, SEE_DOOR);

    // ---- 3. An hour out: the sign up, the boss gone -------------------------------------------------
    await boss.keyboard.press('KeyE');
    await boss.waitForSelector('.away-out');
    await boss.locator('.away-pick[data-pick="hour"]').click();
    await waitState(staff, 'out');
    await frames(staff, 12);
    note('employee sees: boss shown, sign up', { boss: await bossShown(staff), sign: await signShown(staff) });
    assert.equal(await bossShown(staff), false, 'the boss is gone');
    assert.equal(await signShown(staff), true, 'the sign is up');
    await shot(staff, '3-door-out-sign-boss-gone');
    await shot(boss, '3b-boss-own-view-out');
    // Teleporting isn't touching: the boss is still out until they press something, past the 30 s since the last back.
    await settle(30_500);
    await boss.keyboard.press('ShiftLeft');
    await waitState(staff, 'here');
    await frames(staff);
    note('after a key', { state: await awayState(staff), boss: await bossShown(staff), sign: await signShown(staff) });

    // ---- 4. Off on the bike: gone from the garage --------------------------------------------------
    await stand(staff, SEE_GARAGE);
    assert.equal(await bikeShown(staff), true, 'the bike is there');
    await shot(staff, '4a-garage-bike-there');
    await settle(31_000);
    await stand(boss, { ...BIKE, yaw: 0, dist: 3 });
    note('hint at the bike', await hint(boss));
    note('employee hint at the bike', await (async () => { await stand(staff, { ...BIKE, z: BIKE.z + 0.2, yaw: 0, dist: 3 }); return hint(staff); })());
    await boss.keyboard.press('KeyE');
    await waitState(staff, 'ride');
    await stand(staff, SEE_GARAGE);
    note('employee sees: bike, boss', { bike: await bikeShown(staff), boss: await bossShown(staff) });
    assert.equal(await bikeShown(staff), false, 'the bike is gone');
    assert.equal(await bossShown(staff), false, 'the boss is gone');
    await shot(staff, '4-garage-bike-gone');
    await shot(boss, '4b-boss-own-view-riding');
    // A click on the scene is back too.
    await settle(30_500);
    await boss.mouse.click(300, 300);
    await waitState(staff, 'here');
    await frames(staff);
    note('back again', { bike: await bikeShown(staff), boss: await bossShown(staff) });
    note('everything the boss sent', await sent(boss));
  }
} catch (e) {
  note('failure', String(e?.stack ?? e));
  for (const [i, p] of pages.entries()) await shot(p, `failure-${i}`).catch(() => {});
  process.exitCode = 1;
} finally {
  note('page errors', errors);
  await writeFile(`${out}/log.json`, JSON.stringify(log, null, 2));
  await browser.close();
}
