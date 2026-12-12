// Headless evidence for the boss's loft (a disposable local office on 127.0.0.1:4709 or 4751; it never sends anything to
// a pane): the loft from downstairs and up close, the hint bar standing at the computer and sitting in the chair, the
// monitor's card table, J (the browser build, if it was made here), and floor one where the separate boss office used to
// stand. The computer has J alone (features/bossoffice OTHER_GAMES); tests/browser/boss-web-balatro.mjs checks the game.
import { chromium } from 'playwright-core';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const [base, out] = process.argv.slice(2);
if (!base || !out || !['4709', '4751', '4752'].includes(new URL(base).port) || new URL(base).hostname !== '127.0.0.1') throw new Error('Use a test office on 127.0.0.1:4709, 4751 or 4752');
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true, channel: 'chromium', args: ['--force-device-scale-factor=2', '--window-size=1440,987', '--use-angle=metal', '--enable-gpu'] });
const context = await browser.newContext({ viewport: null });
await context.addInitScript(() => {
  if (!localStorage.getItem('agent-office.profile')) localStorage.setItem('agent-office.profile', JSON.stringify({ name: '老板', color: '#4f86f7', look: { skin: 2, hair: 1, style: 0 } }));
});
const page = await context.newPage();
page.setDefaultTimeout(15000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const shot = (name) => page.screenshot({ path: `${out}/${name}.png` });
const log = [];
const note = (what, value) => { log.push({ what, value }); console.log(JSON.stringify({ what, value })); };
const frames = async (n = 6) => {
  const f = await page.evaluate(() => window.__office.renderer.info.render.frame);
  await page.waitForFunction(({ f, n }) => window.__office.renderer.info.render.frame > f + n, { f, n });
};
const hint = () => page.evaluate(() => document.querySelector('#hint')?.classList.contains('hidden') ? '(hidden)' : document.querySelector('#hint')?.textContent);
/** Puts you on `it`'s floor, `dz` in front of it, looking at the monitor (north), in third or first person. */
const stand = async (x, z, y, yaw = null) => {
  await page.evaluate(({ x, z, y, yaw }) => { const p = window.__office.player; p.stand(); p.clearKeys(); p.pos.set(x, y, z); p.vy = 0; p.camYaw = yaw ?? window.__bossOffice.desk.screen.parent.rotation.y; p.updateCamera(true); }, { x, z, y, yaw });
  await frames();
};
try {
  // A native office asks for its password (OFFICE_TEST_PASSWORD); a herdr one doesn't.
  if (process.env.OFFICE_TEST_PASSWORD) await context.request.post(`${base}/api/login`, { data: { password: process.env.OFFICE_TEST_PASSWORD } });
  await page.goto(base);
  await page.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'));
  if (await page.locator('.elevator .close').isVisible()) await page.locator('.elevator .close').click();
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__office.player.enabled);
  const desk = await page.evaluate(() => { const i = window.__office.office.interactables.find((i) => i.kind === 'bossoffice'); return i && { x: i.x, y: i.y, z: i.z }; });
  assert.ok(desk, 'the loft desk has a computer');
  note('computer', desk);

  /** The camera `dist` meters away, `pitch` radians above, behind a player who stands at (x, z) on floor `y` looking along `yaw` (0 is north, pi is south). */
  const look = async (x, z, y, yaw, pitch, dist) => {
    await stand(x, z, y, yaw);
    await page.evaluate(({ pitch, dist }) => { const p = window.__office.player; p.camPitch = pitch; p.camDist = dist; p.updateCamera(true); }, { pitch, dist });
    await frames(12);
  };

  // Floor one where the separate office stood (x -3.4, z 8.3), from above and from the south.
  await look(-3.4, 8.3, 0, 0, 1.15, 12);
  await shot('1-floor-one-from-above');
  await look(-3.4, 8.3, 0, 0, 0.35, 8);
  await shot('1b-floor-one-from-the-side');

  // The loft from downstairs, and its jester poster and sign from inside.
  await look(14, 4.5, 0, Math.PI, 0.3, 7);
  await shot('2-loft-from-below');
  await look(12, 11.4, desk.y, Math.PI, 0.1, 2.6);
  await shot('2b-poster-and-sign');

  // Sit in the boss's chair (E on the chair), then switch to first person: Settings has the switch, as
  // camera-transitions.mjs uses it.
  const seat = await page.evaluate(() => { const i = window.__office.office.interactables.find((i) => i.kind === 'seat' && i.seatId === 'boss-chair'); return { x: i.x, y: i.y, z: i.z }; });
  await stand(seat.x, seat.z, seat.y);
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => window.__office.player.seat?.seatId === 'boss-chair');
  await page.evaluate(() => { const p = window.__office.player; p.camPitch = 0.45; p.camDist = 2.6; p.updateCamera(true); });
  await frames(12);
  note('hint in the chair, third person', await hint());
  await shot('4-in-the-chair-third-person');
  await page.keyboard.press('Tab');
  await page.getByRole('menuitem', { name: /设置/ }).press('Enter');
  await page.getByRole('radio', { name: /第一人称/ }).press('Enter');
  await page.locator('.settings .close').press('Enter');
  await page.waitForFunction(() => window.__office.player.locked);
  const aimDown = (pitch) => page.evaluate((pitch) => { const p = window.__office.player; p.lookPitch = -pitch; p.updateCamera(true); }, pitch);
  await aimDown(0.3);
  await frames(12);
  note('hint in the chair, first person, looking at the monitor', await hint());
  await shot('4b-in-the-chair-first-person');

  // The monitor shows the card table.
  await page.waitForFunction(() => { const d = window.__bossOffice.desk; return d.screen.material.map === d.idle.texture; }, null, { timeout: 20000 });
  await aimDown(0.2);
  await shot('4c-monitor-card-table');

  // Standing at the desk instead.
  await page.keyboard.down('KeyW');
  await page.waitForFunction(() => !window.__office.player.seat);
  await page.keyboard.up('KeyW');
  await stand(desk.x + 0.55, desk.z, desk.y);
  await aimDown(0.3);
  await frames(12);
  note('hint at the computer', await hint());
  await shot('3-at-the-computer');

  // The card table on the monitor, and nothing else: with Minesweeper off it no longer takes turns with it.
  const maps = [];
  for (let i = 0; i < 2; i++) {
    maps.push(await page.evaluate(() => { const d = window.__bossOffice.desk; return d.screen.material.map === d.idle.texture ? 'cards' : 'mines'; }));
    await page.waitForTimeout(8200);
  }
  note('monitor pictures', maps);
  assert.deepEqual(maps, ['cards', 'cards']);

  // J: the browser build, when it was made here.
  const ready = await page.evaluate(async () => (await (await fetch('/boss/balatro-web/status')).json()).ready);
  note('web build ready', ready);
  if (ready) {
    await page.waitForFunction(() => window.__bossOffice.web.ready());
    await frames(12);
    note('hint at the computer with the web build', await hint());
    await page.keyboard.press('KeyJ');
    await page.waitForSelector('.balatro-window');
    await page.waitForTimeout(25000);
    await shot('6-web-balatro');
    await page.locator('.balatro-window').press('Escape').catch(() => {});
    await page.evaluate(() => document.querySelector('.balatro-window .close')?.click());
  }
} catch (e) {
  note('failure', String(e));
  await shot('failure').catch(() => {});
  process.exitCode = 1;
} finally {
  note('page errors', errors);
  await writeFile(`${out}/log.json`, JSON.stringify(log, null, 2));
  await browser.close();
}
