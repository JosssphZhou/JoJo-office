// Headless evidence for the boss's being away acted out (features/away/show.ts), on the disposable office
// from tests/browser/away-office.ts: out of the front door with the sign hung up, off on the bike, smoking
// at the railing with rings going up, asleep at the desk with Zzz over them when the computer has gone
// quiet, and back again from each; seen by the boss and by a second browser signed in as an employee,
// plus a third that comes in while the boss is out and a look at the hint bar by the boss.
//
//   npx tsx tests/browser/away-office.ts 4733 &   # prints its url, idle file and password
//   OFFICE_TEST_PASSWORD=… node tests/browser/away-acting.mjs http://127.0.0.1:4733 <out> <idle file> [boss name]
//
// It never sends anything to a pane.
import { chromium } from 'playwright-core';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const [base, out, idleFile, king = 'Demo Boss'] = process.argv.slice(2);
if (!base || !out || !idleFile || new URL(base).hostname !== '127.0.0.1' || new URL(base).port === '4610') throw new Error('Use a test office on 127.0.0.1, never the live one on 4610');
await mkdir(out, { recursive: true });
// A real pixel ratio of 2 (--force-device-scale-factor), as a Retina Mac has, with the page told the same.
const browser = await chromium.launch({ headless: true, channel: 'chromium', args: ['--force-device-scale-factor=2'] });
const log = [];
const note = (what, value) => {
  log.push({ what, value });
  console.log(JSON.stringify({ what, value }));
};
const errors = [];

/** A signed-in page as `name`, in the office. */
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
  return page;
}

const frames = async (page, n = 8) => {
  const f = await page.evaluate(() => window.__office.renderer.info.render.frame);
  await page.waitForFunction(({ f, n }) => window.__office.renderer.info.render.frame > f + n, { f, n });
};
/** Stands `page`'s player at (x, y, z) facing `yaw` (π/2 is west); third person `dist` behind and `pitch` above, or first person with `look`. */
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
const waitState = (page, s) => page.waitForFunction((s) => window.__office.store.away?.status.state === s, s, { timeout: 20000 });
/** What `page` shows of the boss: their figure, the stand-in and its beat, the sign, the bike, the rings and the Zzz. */
const seen = (page) => page.evaluate((king) => {
  const o = window.__office;
  const show = o.away.show;
  let figure = null;
  if (o.store.peers.get(o.store.you)?.name === king) figure = o.me.root.visible;
  else for (const [id, r] of o.remotes) if (o.store.peers.get(id)?.name === king) figure = r.person.root.visible;
  return {
    state: o.store.away?.status.state ?? null,
    rest: show.rest,
    figure,
    standIn: show.actor.active ? show.actor.beat : null,
    sign: o.office.away.sign.group.visible,
    bike: o.office.away.bike.visible,
    rings: show.rings.group.children.filter((c) => c.visible).length,
    zzz: !!show.zzz.group.parent,
  };
}, king);
const waitWalkDone = (page, ms = 30000) => page.waitForFunction(() => !window.__office.away.show.actor.active || window.__office.away.show.actor.beat === 'lean', null, { timeout: ms });
/** Until the stand-in is `k` (0 … 1) of the way through what it's playing. */
const waitProgress = (page, k) => page.waitForFunction((k) => window.__office.away.show.actor.active && window.__office.away.show.actor.progress >= k, k, { timeout: 30000 });
/** Anything the boss does on their page is back; the office takes one back at most every 30 s. */
let lastBack = 0;
async function back(boss) {
  const wait = lastBack + 31_000 - Date.now();
  if (wait > 0) await boss.waitForTimeout(wait);
  await boss.keyboard.press('ShiftLeft');
  lastBack = Date.now();
}

const DOOR = { x: -17.1, z: 6.5 };
const BIKE = { x: 5, y: -3.6, z: -11.1 };
const ASH = { x: -8.2, z: 15.45 };
const CHAIR = { key: 'boss-chair:0', seatId: 'boss-chair', x: 14.446308089205687, y: 3, z: 10.602265275468437, rotY: 4.980755191290597, hips: 0.62, out: -0.8 };

const boss = await open(king, '#4f86f7');
const staff = await open('小林', '#e76f51');
const pages = [boss, staff];

try {
  await writeFile(idleFile, '0');
  await waitState(boss, 'here');

  // ---- 1. Out of the front door, the sign up, and back in ---------------------------------------------
  await stand(boss, { ...DOOR, x: DOOR.x + 0.6, yaw: Math.PI / 2, pitch: 0.2, dist: 4.5 });
  await stand(staff, { x: -11.5, z: 8.2, yaw: Math.PI / 2 + 0.25, look: -0.08 });
  await boss.keyboard.press('KeyE');
  await boss.waitForSelector('.away-out');
  await boss.locator('.away-pick[data-pick="hour"]').click();
  await waitState(staff, 'out');
  await staff.waitForTimeout(500);
  await shot(staff, '1a-出门-同事看-走向大门');
  await shot(boss, '1a-出门-老板看-走向大门');
  note('out, under way (staff)', await seen(staff));
  await staff.waitForTimeout(700);
  await shot(staff, '1b-出门-同事看-推门出去');
  await waitWalkDone(staff);
  await frames(staff, 20);
  note('out, gone (staff)', await seen(staff));
  assert.deepEqual(await seen(staff).then((s) => [s.figure, s.sign, s.standIn]), [false, true, null], 'gone, the sign up');
  await shot(staff, '1c-出门-同事看-人走了门口挂牌');
  await shot(boss, '1c-出门-老板看-人走了门口挂牌');
  // The sign up close, from inside.
  await stand(staff, { x: -15.6, z: 7.6, yaw: Math.PI / 2 - 0.35, look: 0.05 });
  await shot(staff, '1d-出门-同事看-外出牌近看');
  // By where the boss went out: the hint bar says they're out.
  await stand(staff, { x: DOOR.x + 1.4, z: DOOR.z + 0.6, yaw: Math.PI / 2 - 0.4, pitch: 0.2, dist: 4 });
  const outHint = await hint(staff);
  note('employee hint by the door, boss out', outHint);
  await shot(staff, '1e-出门-同事走近-提示栏');
  assert.match(outHint, new RegExp(`${king}\\s*外出`));
  // Someone coming in now finds the sign up and nobody there.
  await stand(staff, { x: -11.5, z: 8.2, yaw: Math.PI / 2 + 0.25, look: -0.08 });
  const late = await open('小陈', '#2a9d8f');
  await stand(late, { x: -14.5, z: 8, yaw: 1.51, look: 0.05 });
  note('late arrival sees', await seen(late));
  assert.deepEqual(await seen(late).then((s) => [s.state, s.figure, s.sign]), ['out', false, true], 'came in to the sign up and nobody there');
  await shot(late, '1f-出门-晚进楼的人看到挂牌');
  await late.context().close();
  // Back: up the steps, in at the door, back where they left.
  await stand(staff, { x: -11.5, z: 8.2, yaw: Math.PI / 2 + 0.25, look: -0.08 });
  await back(boss);
  await waitState(staff, 'here');
  await waitProgress(staff, 0.9);
  await shot(staff, '1g-出门回来-同事看-进门');
  note('out, coming back (staff)', await seen(staff));
  await waitWalkDone(staff);
  await frames(staff, 20);
  note('out, back (staff)', await seen(staff));
  assert.deepEqual(await seen(staff).then((s) => [s.figure, s.sign, s.standIn]), [true, false, null], 'back where they left, the sign down');
  await shot(staff, '1h-出门回来-同事看-复位');
  await shot(boss, '1h-出门回来-老板看-复位');

  // ---- 2. Off on the bike, and back -----------------------------------------------------------------
  await stand(boss, { ...BIKE, z: BIKE.z + 0.3, yaw: 0.3, pitch: 0.45, dist: 6 });
  await stand(staff, { x: 3, y: -3.6, z: -2, yaw: -0.3, look: -0.05 });
  await shot(staff, '2a-骑车前-同事看-车库自行车');
  await boss.keyboard.press('KeyE');
  await waitState(staff, 'ride');
  await waitProgress(staff, 0.05);
  await shot(staff, '2b-骑车-同事看-上车');
  await shot(boss, '2b-骑车-老板看-上车');
  await waitProgress(staff, 0.13);
  await shot(staff, '2c-骑车-同事看-蹬出车库');
  note('ride, under way (staff)', await seen(staff));
  await waitWalkDone(staff);
  await frames(staff, 20);
  note('ride, gone (staff)', await seen(staff));
  assert.deepEqual(await seen(staff).then((s) => [s.figure, s.bike, s.standIn]), [false, false, null], 'gone, and the bike with them');
  await shot(staff, '2d-骑车-同事看-人和车都不在');
  await stand(staff, { x: BIKE.x + 0.4, y: BIKE.y, z: BIKE.z - 0.1, yaw: 0.4, pitch: 0.2, dist: 4 });
  note('employee hint by the bike spot, boss riding', await hint(staff));
  await shot(staff, '2e-骑车-同事走近-提示栏');
  await stand(staff, { x: 3, y: -3.6, z: -2, yaw: -0.3, look: -0.05 });
  await back(boss);
  await waitState(staff, 'here');
  await waitProgress(staff, 0.82);
  await shot(staff, '2f-骑车回来-同事看-骑进车库');
  note('ride, coming back (staff)', await seen(staff));
  await waitWalkDone(staff);
  await frames(staff, 20);
  note('ride, back (staff)', await seen(staff));
  assert.deepEqual(await seen(staff).then((s) => [s.figure, s.bike, s.standIn]), [true, true, null], 'back, the bike parked again');
  await shot(staff, '2g-骑车回来-同事看-复位');
  await shot(boss, '2g-骑车回来-老板看-复位');

  // ---- 3. A smoke at the railing, rings going up, and back in ------------------------------------------
  await stand(boss, { ...ASH, yaw: Math.PI, pitch: 0.2, dist: 4 });
  await stand(staff, { x: -7.15, y: -3.6, z: 19.5, yaw: 0, look: 0.7 });
  await boss.keyboard.press('KeyE');
  await waitState(staff, 'smoke');
  await staff.waitForTimeout(700);
  await shot(staff, '3a-抽烟-同事看-走到栏杆');
  await staff.waitForTimeout(6000);
  note('smoke, leaning (staff)', await seen(staff));
  await shot(staff, '3b-抽烟-同事看-倚栏杆烟圈');
  await shot(boss, '3b-抽烟-老板看-倚栏杆烟圈');
  await stand(staff, { x: -4, z: 14, yaw: 1.98, look: 0.08 });
  await shot(staff, '3b2-抽烟-同事在阳台看');
  await stand(staff, { x: -7.15, y: -3.6, z: 19.5, yaw: 0, look: 0.7 });
  await staff.waitForTimeout(2500);
  await shot(staff, '3c-抽烟-同事看-烟圈继续');
  const s3 = await seen(staff);
  assert.equal(s3.standIn, 'lean', 'leaning on the railing');
  await stand(staff, { x: -7.3, z: 15.2, yaw: 2.08, look: -0.3 });
  note('employee hint by the boss, smoking', await hint(staff));
  await shot(staff, '3d-抽烟-同事走近-提示栏');
  await stand(staff, { x: -7.15, y: -3.6, z: 19.5, yaw: 0, look: 0.7 });
  await back(boss);
  await waitState(staff, 'here');
  await staff.waitForTimeout(500);
  await shot(staff, '3e-抽烟回来-同事看-掐灭烟');
  await staff.waitForTimeout(1300);
  await shot(staff, '3f-抽烟回来-同事看-转身回去');
  await waitWalkDone(staff);
  await frames(staff, 20);
  note('smoke, back (staff)', await seen(staff));
  assert.deepEqual(await seen(staff).then((s) => [s.figure, s.standIn]), [true, null], 'back where they left');
  await shot(staff, '3g-抽烟回来-同事看-复位');

  // ---- 4. Gone quiet at the desk: asleep over it, Zzz, and a stretch awake --------------------------
  await stand(boss, { x: CHAIR.x, y: CHAIR.y, z: CHAIR.z, yaw: 0 });
  await boss.evaluate((place) => {
    const o = window.__office;
    o.player.sit(place);
    o.me.sit(place.hips);
    o.net.send({ t: 'sit', seat: place.key });
  }, CHAIR);
  await stand(staff, { x: 11.4, y: 3, z: 8.6, yaw: -2.2, look: -0.12 }).catch(() => {});
  await staff.waitForTimeout(1500);
  await shot(staff, '4a-空闲前-同事看-老板坐在桌前');
  // The computer untouched for 16 minutes (the office reads it every second here).
  await writeFile(idleFile, String(16 * 60_000));
  await waitState(staff, 'idle');
  await staff.waitForTimeout(2500);
  note('idle (staff)', await seen(staff));
  const s4 = await seen(staff);
  assert.deepEqual([s4.figure, s4.zzz], [true, true], 'asleep in their seat, Zzz over them');
  await shot(staff, '4b-空闲-同事看-趴桌睡Zzz');
  await shot(boss, '4b-空闲-老板看-趴桌睡Zzz');
  await stand(staff, { x: 13.4, y: 3, z: 9.4, yaw: -2.4, pitch: 0.3, dist: 3.5 });
  note('employee hint by the boss, asleep', await hint(staff));
  await shot(staff, '4c-空闲-同事走近-提示栏');
  await stand(staff, { x: 11.4, y: 3, z: 8.6, yaw: -2.2, look: -0.12 });
  // Back at the computer: the idle time drops, and the office says they're here.
  await writeFile(idleFile, '0');
  await waitState(staff, 'here');
  // Up off the desk, then the stretch (see poses.ts): a few frames through it.
  await staff.waitForTimeout(1300);
  for (const n of [1, 2, 3]) await shot(staff, `4d${n}-空闲回来-同事看-伸懒腰`);
  await staff.waitForTimeout(1600);
  note('idle, back (staff)', await seen(staff));
  assert.equal((await seen(staff)).zzz, false, 'no Zzz once awake');
  await shot(staff, '4e-空闲回来-同事看-复位');
} catch (e) {
  note('failure', String(e?.stack ?? e));
  for (const [i, p] of pages.entries()) await shot(p, `failure-${i}`).catch(() => {});
  process.exitCode = 1;
} finally {
  note('page errors', errors);
  await writeFile(`${out}/log.json`, JSON.stringify(log, null, 2));
  await browser.close();
}
