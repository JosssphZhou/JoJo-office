// Headless evidence that the web version of Balatro keeps running between visits (a disposable local office on
// 127.0.0.1:4751 started with AGENT_OFFICE_BOSS_OFFICE=1; it never sends anything to a pane):
//
//   node tests/browser/boss-balatro-keep.mjs http://127.0.0.1:4751 <out> [password]
//
// With real keys and clicks: J at the boss's chair opens a new run; it skips the small blind and sits down at the big
// one. Another tab in front for a while doesn't close it. ✕ hides it, and it sleeps (no frames, sound suspended) while
// the player spends two minutes downstairs; back at the chair, J shows the same page on the same run. It measures the
// browser's CPU with the game shown and hidden. After a reload of the office, J and Continue carry the run on. Quit
// takes the page down, and the next J loads a new one; so does the game's own QUIT. WAIT_S changes the two minutes.
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const [base, out, password = 'test'] = process.argv.slice(2);
if (!base || !out || !['4751', '4752'].includes(new URL(base).port) || new URL(base).hostname !== '127.0.0.1') throw new Error('Use a test office on 127.0.0.1:4751 or 4752');
const WAIT_S = Number(process.env.WAIT_S ?? 120);
await mkdir(out, { recursive: true });

const log = [];
const note = (what, value) => { log.push({ what, value }); console.log(JSON.stringify({ what, value })); };
const errors = [];

const browser = await chromium.launch({ headless: true, channel: 'chromium', args: ['--use-gl=angle', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--force-device-scale-factor=2', '--window-size=1440,987'] });
const context = await browser.newContext({ viewport: null });
await context.addInitScript(() => {
  if (!localStorage.getItem('agent-office.profile')) localStorage.setItem('agent-office.profile', JSON.stringify({ name: '老板', color: '#4f86f7', look: { skin: 2, hair: 1, style: 0 } }));
});
await context.request.post(`${base}/api/login`, { data: { password } });
const page = await context.newPage();
page.setDefaultTimeout(30000);
page.on('pageerror', (e) => errors.push(e.message));
const shot = (name) => page.screenshot({ path: `${out}/${name}.png` });

/** Seconds of CPU the browser's processes have used so far, by kind (renderer, gpu, the rest). */
function cpu() {
  const rows = execFileSync('ps', ['-A', '-o', 'pid=,ppid=,time=,command='], { encoding: 'utf8' }).trim().split('\n').map((l) => {
    const [, pid, ppid, time, command] = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(l);
    const secs = time.split(':').reduce((t, x) => t * 60 + Number(x), 0);
    return { pid: +pid, ppid: +ppid, secs, command };
  });
  // The browser is started by this script, so its processes are this one's descendants.
  const mine = new Set([process.pid]);
  for (let grew = true; grew;) {
    grew = false;
    for (const r of rows) if (!mine.has(r.pid) && mine.has(r.ppid)) (mine.add(r.pid), (grew = true));
  }
  const sum = { renderer: 0, gpu: 0, other: 0 };
  for (const r of rows) if (mine.has(r.pid) && r.pid !== process.pid && /hrom/.test(r.command)) sum[/--type=renderer/.test(r.command) ? 'renderer' : /--type=gpu-process/.test(r.command) ? 'gpu' : 'other'] += r.secs;
  return sum;
}
/** The browser's CPU over `secs` seconds, as a percentage of one core, by kind. */
async function cpuOver(secs) {
  const a = cpu();
  await page.waitForTimeout(secs * 1000);
  const b = cpu();
  return Object.fromEntries(Object.keys(a).map((k) => [k, Math.round(((b[k] - a[k]) / secs) * 1000) / 10]));
}

const frames = async (n = 6) => {
  const f = await page.evaluate(() => window.__office.renderer.info.render.frame);
  await page.waitForFunction(({ f, n }) => window.__office.renderer.info.render.frame > f + n, { f, n });
};
const hint = () => page.evaluate(() => (document.querySelector('#hint')?.classList.contains('hidden') ? '(hidden)' : document.querySelector('#hint')?.textContent));
const stand = async ({ x, y, z }, yaw = null) => {
  await page.evaluate(({ x, z, y, yaw }) => { const p = window.__office.player; p.stand(); p.clearKeys(); p.pos.set(x, y, z); p.vy = 0; p.camYaw = yaw ?? window.__bossOffice.desk.screen.parent.rotation.y; p.camPitch = 0.35; p.camDist = 3.2; p.updateCamera(true); }, { x, z, y, yaw });
  await frames(12);
};
/** The game's page, its state from keep.js, and whether its window shows. */
const game = () => page.evaluate(() => {
  const frame = document.querySelector('.balatro-frame');
  const win = frame?.contentWindow;
  const layer = document.querySelector('.balatro-layer');
  return { frames: document.querySelectorAll('.balatro-frame').length, shown: !!layer?.classList.contains('shown'), visibility: layer && getComputedStyle(layer).visibility, mark: win?.__mark ?? null, state: win?.officeState?.() ?? null, modal: !!window.__office && document.querySelectorAll('#modal-root > *').length };
});
/** Clicks the game at (`fx`, `fy`), as fractions of its canvas, and waits for it to answer. */
const tap = async (fx, fy, wait = 3000) => {
  const box = await page.evaluate(() => { const r = document.querySelector('.balatro-frame').contentDocument.getElementById('canvas').getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; });
  const frameBox = await page.locator('.balatro-frame').boundingBox();
  await page.mouse.move(frameBox.x + box[0] + box[2] * fx, frameBox.y + box[1] + box[3] * fy, { steps: 5 });
  await page.waitForTimeout(400);
  await page.mouse.down();
  await page.waitForTimeout(120);
  await page.mouse.up();
  await page.waitForTimeout(wait);
};
/** Into the office, the welcome closed, the web build seen. */
async function enter() {
  await page.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'), null, { timeout: 60000 });
  if (await page.locator('.elevator .close').isVisible()) await page.locator('.elevator .close').click();
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__office.player.enabled);
  await page.waitForFunction(() => window.__bossOffice.web.ready(), null, { timeout: 70000 });
}
/** J at the boss's chair, and the game on its title screen. */
async function pressJ(fresh) {
  await stand(chair);
  assert.match(await hint(), /J小丑牌/);
  await page.keyboard.press('KeyJ');
  await page.waitForFunction(() => document.querySelector('.balatro-layer.shown'));
  if (!fresh) return;
  await page.waitForFunction(() => document.querySelector('.balatro-frame')?.contentDocument?.getElementById('loadingCanvas')?.style.display === 'none', null, { timeout: 120000 });
  // The title screen's buttons take clicks once its intro is over.
  await page.waitForTimeout(20000);
}
let chair, downstairs;

async function main() {
  await page.goto(base);
  await enter();
  downstairs = await page.evaluate(() => { const p = window.__office.player.pos; return { x: p.x, y: p.y, z: p.z }; });
  chair = await page.evaluate(() => { const i = window.__office.office.interactables.find((i) => i.kind === 'seat' && i.seatId === 'boss-chair'); return { x: i.x, y: i.y, z: i.z + 0.3 }; });
  note('downstairs and the chair', { downstairs, chair });
  note('before J', await game());
  await stand(chair);
  note('cpu before the game was opened, % of a core', await cpuOver(20));

  // 1. J opens a new run: skip the small blind, sit down at the big one.
  await pressJ(true);
  await page.evaluate(() => (document.querySelector('.balatro-frame').contentWindow.__mark = 'first visit'));
  await shot('1-标题画面');
  await tap(0.29, 0.855);
  await tap(0.5, 0.77, 5000);
  await shot('1-选盲注');
  await tap(0.368, 0.8, 5000);
  await shot('1-跳过小盲注');
  // Some of the tags a skip earns open a booster pack straight away: skip that too (where there's no pack, the
  // spot is empty table).
  await tap(0.686, 0.89, 4000);
  await tap(0.533, 0.35, 8000);
  await shot('1-第二个盲注');
  note('playing', await game());

  // Another tab in front, the office's in the background: nothing closes.
  const other = await context.newPage();
  await other.goto('about:blank');
  await other.bringToFront();
  await page.waitForTimeout(5000);
  await page.bringToFront();
  await other.close();
  const afterTab = await game();
  note('after another tab was in front', afterTab);
  assert.ok(afterTab.shown && afterTab.mark === 'first visit', 'another tab in front closes nothing');

  note('cpu with the game shown, % of a core', await cpuOver(20));

  // 2. ✕ hides it; it sleeps.
  await page.locator('.balatro-window .close').click();
  await page.waitForFunction(() => !document.querySelector('.balatro-layer.shown'));
  const hidden = await game();
  note('after ✕', hidden);
  assert.equal(hidden.frames, 1, 'the page is still there');
  assert.equal(hidden.mark, 'first visit');
  assert.equal(hidden.visibility, 'hidden');
  assert.ok(hidden.state.asleep && hidden.state.paused, 'asleep, its loop stopped');
  assert.ok(hidden.state.sounds.every((s) => s !== 'running'), 'quiet');
  await shot('2-关掉以后回到阁楼');
  note('cpu with the game hidden, % of a core', await cpuOver(20));

  // Two minutes downstairs.
  await stand(downstairs);
  await shot('2-在楼下');
  await page.waitForTimeout(Math.max(0, WAIT_S - 20) * 1000);
  const away = await game();
  note(`after ${WAIT_S} s downstairs`, away);
  assert.equal(away.state.frames, hidden.state.frames, 'no frames drawn while hidden');

  // Back at the chair, J: the same page, on the same run.
  await pressJ(false);
  await page.waitForTimeout(1500);
  const back = await game();
  note('back, after J', back);
  assert.equal(back.mark, 'first visit', 'the same page');
  assert.ok(!back.state.asleep && back.state.frames > away.state.frames, 'awake and drawing');
  assert.ok(back.state.sounds.every((s) => s === 'running'), 'sound back');
  await shot('2-回来按J还是同一局');

  // Let the run's save reach IndexedDB (the game saves 5 s after a change, keep.js writes back every 5 s).
  await page.waitForTimeout(12000);

  // 4. A reload of the office: J, PLAY, and the run carries on.
  await page.reload();
  await enter();
  await pressJ(true);
  await shot('4-刷新后标题画面');
  await tap(0.29, 0.855);
  await shot('4-继续');
  await tap(0.5, 0.77, 8000);
  await shot('4-刷新后接着这一局');
  // The first time a run is carried on, the game says it can be (a "Joker Unlocked!" card over the table).
  await tap(0.5, 0.75, 4000);
  await shot('4-刷新后接着这一局-牌桌');
  note('after the reload', await game());

  // 5. Quit: the page goes; J loads a new one.
  await page.locator('.balatro-quit').click();
  await page.waitForFunction(() => !document.querySelector('.balatro-layer'), null, { timeout: 10000 });
  note('after Quit', await game());
  await frames(12);
  await shot('5-退出以后');
  await pressJ(true);
  const fresh = await game();
  note('J after Quit', fresh);
  assert.equal(fresh.mark, null, 'a new page');
  await shot('5-退出后再按J是新开的');

  // The game's own QUIT, on its title screen, does what the window's Quit does.
  await tap(0.56, 0.835, 4000);
  await page.waitForFunction(() => !document.querySelector('.balatro-layer'), null, { timeout: 10000 });
  const own = await game();
  note("after the game's own QUIT", own);
  assert.equal(own.frames, 0, "the game's own QUIT takes the page down");
  await frames(12);
  await shot('5-游戏自己的退出也关掉');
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
