// Walks the floor's main routes (docs/office-flow.md) on a local office with the real controls: holds W
// and turns toward each corner in turn, the way a person would, and fails if the walker gets stuck on
// something (a wall, a fixture) or arrives without the press-E hint for what it walked to. A screenshot
// at every corner is the record. Read-only: it starts no workers and writes nothing to the office.
//
//   OFFICE_TEST_PASSWORD=… node tests/browser/office-flow.mjs http://127.0.0.1:4721 <out-dir> [floor-id]
import { chromium } from 'playwright-core';
import { mkdir, writeFile } from 'node:fs/promises';

const [base, out, floor] = process.argv.slice(2);
if (!base || !out || !process.env.OFFICE_TEST_PASSWORD || !['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('A local office, an output folder and OFFICE_TEST_PASSWORD are needed');
await mkdir(out, { recursive: true });

/** Each route: where it starts, its corners, and what the hint bar should offer at the end (a piece of its text). */
const ROUTES = [
  { name: '电梯到长桌东头', from: [8.5, -11.6], pts: [[8.4, -9], [7.4, -4.5], [4.9, -3]], hint: null },
  { name: '长桌到看板', from: [4.9, -3], pts: [[4.6, -6.4], [-8.6, -6.4], [-8.8, -10.3], [-11, -10.4]], hint: /Issues|议题/ },
  { name: '长桌到 Linear 白板', from: [4.9, -3], pts: [[4.6, -6.4], [-14, -6.6], [-14, -10.6]], hint: /[Ww]hiteboard|白板|Linear/ },
  { name: '长桌到原街机位置', from: [4.9, -3], pts: [[4.6, -6.4], [-3.9, -6.6], [-3.9, -7.6]], hint: null },
  { name: '电梯到会议室投影幕', from: [8.5, -11.6], pts: [[8.4, -9], [8, 6.8], [10.7, 7.2], [10.7, 8.8], [16.2, 8.8], [16.5, 10.4]], hint: /[Pp]rojector|投影|video|视频/ },
  { name: '电梯到休息区', from: [8.5, -11.6], pts: [[8.4, -9], [9, -3.4], [12.6, -2.4]], hint: /TV|电视|[Cc]ouch|沙发/ },
  { name: '电梯到会议室', from: [8.5, -11.6], pts: [[8.4, -9], [8, 6.8], [10.7, 7.2], [10.7, 9.4]], hint: null },
  { name: '电梯到阁楼', from: [8.5, -11.6], pts: [[8.4, -9], [7.4, 9.9], [2.3, 10], [2.3, 12.1], [6, 12.1], [9.6, 12.1], [10.9, 11.58]], hint: null, up: true },
];

const browser = await chromium.launch({ headless: true, args: ['--force-device-scale-factor=2', '--window-size=1440,987', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'], ...(process.env.OFFICE_BROWSER ? { executablePath: process.env.OFFICE_BROWSER } : {}) });
const context = await browser.newContext({ viewport: null });
await context.request.post(`${base}/api/login`, { data: { password: process.env.OFFICE_TEST_PASSWORD } });
await context.addInitScript(() => {
  localStorage.setItem('agent-office.profile', JSON.stringify({ name: 'Route walker', color: '#4f86f7', look: { skin: 2, hair: 1, style: 0 } }));
  localStorage.setItem('agent-office.settings', JSON.stringify({ muted: true, notify: false, view: 'third', needsYouSound: 'off' }));
});
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(base + '/');
await page.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'), null, { timeout: 90_000 });
const close = page.locator('.elevator .close');
if (await close.isVisible().catch(() => false)) await close.click().catch(() => {});
if (floor) {
  await page.evaluate((id) => window.__office.switchFloor(id), floor);
  await page.waitForFunction((id) => window.__office.store.floor === id, floor, { timeout: 20_000 });
}
await page.waitForTimeout(2500);

const results = [];
for (const route of ROUTES) {
  await page.evaluate(([x, z]) => { const p = window.__office.player; if (p.seat) return; p.pos.set(x, 0, z); p.vy = 0; }, route.from);
  await page.waitForTimeout(500);
  const shots = [];
  let stuck = null;
  for (const [i, [tx, tz]] of route.pts.entries()) {
    await page.keyboard.down('KeyW');
    const started = Date.now();
    let last = await page.evaluate(() => window.__office.player.pos.toArray());
    let still = Date.now();
    for (;;) {
      const at = await page.evaluate(([tx, tz]) => {
        const p = window.__office.player;
        p.camYaw = Math.atan2(-(tx - p.pos.x), -(tz - p.pos.z));
        p.lookPitch = -0.15;
        return p.pos.toArray();
      }, [tx, tz]);
      if (Math.hypot(at[0] - tx, at[2] - tz) < 0.45) break;
      // Not 10 cm further on in three seconds: something is in the way.
      if (Math.hypot(at[0] - last[0], at[2] - last[2]) >= 0.1) {
        last = at;
        still = Date.now();
      }
      if (Date.now() - still > 3000 || Date.now() - started > 40_000) {
        const why = await page.evaluate(() => { const p = window.__office.player; return { moving: p.moving, enabled: p.enabled, keys: [...(p.keys ?? [])], seat: p.seat, focused: document.hasFocus() }; });
        stuck = { corner: i, at: at.map((v) => +v.toFixed(2)), to: [tx, tz], ...why };
        break;
      }
      await page.waitForTimeout(100);
    }
    await page.keyboard.up('KeyW');
    await page.waitForTimeout(350);
    const file = `${route.name}-${i + 1}.png`;
    await page.screenshot({ path: `${out}/${file}` });
    shots.push(file);
    if (stuck) break;
  }
  const end = await page.evaluate(() => ({ pos: window.__office.player.pos.toArray().map((v) => +v.toFixed(2)), hint: document.getElementById('hint')?.classList.contains('hidden') ? '' : document.getElementById('hint')?.textContent?.trim() ?? '' }));
  const hintOk = !route.hint || route.hint.test(end.hint);
  const upOk = !route.up || end.pos[1] > 2.5;
  results.push({ route: route.name, ok: !stuck && hintOk && upOk, stuck, end, hintOk, upOk, shots });
  console.log(`${!stuck && hintOk && upOk ? 'ok  ' : 'FAIL'} ${route.name} end ${JSON.stringify(end.pos)} hint「${end.hint.slice(0, 80)}」${stuck ? ' stuck ' + JSON.stringify(stuck) : ''}`);
}
await writeFile(`${out}/routes.json`, JSON.stringify({ results, errors }, null, 2));
await browser.close();
if (errors.length) console.log('page errors:', errors);
process.exitCode = results.every((r) => r.ok) && !errors.length ? 0 : 1;
