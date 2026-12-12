// Whether the main conversation's card terminal jumps: E at the owl opens its card, and for 30 seconds
// the screen the page has painted is read on every animation frame, with a screenshot of the terminal ten
// times a second. What is painted is read off the page's own renderer (the WebGL addon is kept from
// loading for this, so xterm draws rows of text), since the terminal's buffer runs ahead of what is on screen. A frame whose screen lacks the line the pane always ends its conversation with (the
// "Crunched for" line) is a frame where the conversation sat two rows lower, which is the jump.
//
// The pane runs a program that redraws like Claude Code's full-screen interface, dropping that line for a
// few milliseconds each second (tmp script flicker.py in the evidence folder). Against an isolated office
// and herdr session only, never 4610 and never the boss's session:
//   OFFICE_TEST_SESSION=<test> node tests/browser/card-jump.mjs http://127.0.0.1:<port> <evidence folder> <label> [seconds]
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const [base, out, label = 'jump', secondsArg = '30'] = process.argv.slice(2);
const url = base ? new URL(base) : null;
const session = process.env.OFFICE_TEST_SESSION;
if (!url || url.hostname !== '127.0.0.1' || url.port === '4610' || !out || !session || /^(default|boss)/.test(session)) throw new Error('Use 127.0.0.1 (not 4610), OFFICE_TEST_SESSION naming a test session, and an evidence folder');
const seconds = Number(secondsArg);
const MARK = process.env.JUMP_MARK ?? 'Crunched for';
await mkdir(`${out}/${label}-frames`, { recursive: true });

const browser = await chromium.launch({ headless: true, channel: 'chromium', args: ['--force-device-scale-factor=2', '--window-size=1440,900', '--use-angle=metal', '--enable-gpu'] });
try {
  const context = await browser.newContext({ viewport: null });
  await context.addInitScript(() => {
    localStorage.setItem('agent-office.profile', JSON.stringify({ name: 'Demo Boss', color: '#4f86f7', look: { skin: 2, hair: 1, style: 0 } }));
    localStorage.setItem('agent-office.settings', JSON.stringify({ muted: true, notify: false, view: 'first', language: 'zh-CN' }));
  });
  await context.route(/addon-webgl/, (route) => route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  await page.goto(base + '/');
  await page.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading') && window.__office.store.owl, null, { timeout: 90000 });
  await page.waitForTimeout(1500);
  const owlFloor = await page.evaluate(() => window.__office.store.owl?.floor);
  if (owlFloor) await page.evaluate((f) => { const o = window.__office; if (o.store.floor !== f) o.switchFloor(f); }, owlFloor);
  await page.waitForFunction(() => !!window.__owl?.model?.root?.parent, null, { timeout: 30000 });
  const frames = (n) => page.evaluate((n) => new Promise((r) => { let i = 0; const f = () => (++i >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
  await frames(20);
  // Beside the perch, looking at the owl (as tests/browser/staffcard-terminal-only.mjs stands), then E.
  const H = await page.evaluate(() => { const r = window.__owl.model.root.getWorldPosition(window.__office.player.pos.clone()); return { x: r.x, y: r.y, z: r.z }; });
  await page.evaluate(({ x, z }) => { const pl = window.__office.player; pl.setView?.('first'); pl.stand?.(); pl.pos.set(x - 0.7, 3.02, z + 0.9); pl.vy = 0; }, H);
  for (let i = 0; i < 2; i++) {
    await frames(10);
    await page.evaluate(({ x, y, z }) => { const o = window.__office, pl = o.player, c = o.camera.getWorldPosition(pl.pos.clone()); const dx = x - c.x, dy = y + 0.25 - c.y, dz = z - c.z; pl.camYaw = Math.atan2(-dx, -dz); pl.lookPitch = Math.atan2(dy, Math.hypot(dx, dz)); }, H);
  }
  await frames(10);
  await page.keyboard.press('KeyE');
  await page.locator('.staff-card .live-view[data-ready="true"]').waitFor();
  await page.waitForTimeout(1500);
  const renderer = await page.evaluate(() => document.querySelector('.staff-card .live-view').dataset.renderer);
  if (renderer !== 'dom') throw new Error(`the card drew with ${renderer}, not rows of text`);

  // Every animation frame: does the screen have the line? Sampled in the page, so nothing is missed between screenshots.
  await page.evaluate((mark) => {
    const view = document.querySelector('.staff-card .live-view');
    window.__jump = { frames: 0, missing: 0, at: [], scrollTops: new Set() };
    const t0 = performance.now();
    const tick = () => {
      const j = window.__jump;
      if (j.stop) return;
      j.frames++;
      const text = view.querySelector('.xterm-rows')?.textContent ?? '';
      if (!text.includes(mark)) { j.missing++; j.at.push(Math.round(performance.now() - t0)); }
      j.scrollTops.add(Math.round(view.querySelector('.live-host').scrollTop));
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, MARK);
  const term = page.locator('.staff-card .staff-term');
  const shots = [];
  const t0 = Date.now();
  for (let i = 0; Date.now() - t0 < seconds * 1000; i++) {
    const due = t0 + i * 100;
    if (Date.now() < due) await page.waitForTimeout(due - Date.now());
    const file = `${out}/${label}-frames/${String(i).padStart(3, '0')}.png`;
    await term.screenshot({ path: file, animations: 'allow' });
    shots.push({ i, ms: Date.now() - t0, file });
  }
  const jump = await page.evaluate(() => { const j = window.__jump; j.stop = true; return { frames: j.frames, missing: j.missing, at: j.at, scrollTops: [...j.scrollTops] }; });
  // Scrolled up by hand, it stays there while the pane keeps redrawing: nothing pulls it back to the bottom.
  const hostBox = await page.locator('.staff-card .live-host').boundingBox();
  await page.mouse.move(hostBox.x + hostBox.width / 2, hostBox.y + hostBox.height / 2);
  const scrollAt = () => page.evaluate(() => { const h = document.querySelector('.staff-card .live-host'); const v = document.querySelector('.staff-card .live-view'); return { top: Math.round(h.scrollTop), bottom: Math.round(h.scrollHeight - h.clientHeight), away: Number(v.dataset.away) }; });
  const atBottom = await scrollAt();
  await page.mouse.wheel(0, -120);
  await page.waitForTimeout(500);
  const scrolledUp = await scrollAt();
  await page.waitForTimeout(5000);
  const fiveSecondsLater = await scrollAt();
  await page.mouse.wheel(0, 2000);
  await page.waitForTimeout(500);
  const backDown = await scrollAt();
  const scroll = { atBottom, scrolledUp, fiveSecondsLater, backDown, stayed: scrolledUp.top < atBottom.top && fiveSecondsLater.top === scrolledUp.top && fiveSecondsLater.away === scrolledUp.away && backDown.top >= backDown.bottom - 2 };
  const result = { label, seconds, mark: MARK, animationFrames: jump.frames, framesWithoutTheLine: jump.missing, whenMs: jump.at, boxScrollTops: jump.scrollTops, screenshots: shots.length, scroll };
  await writeFile(`${out}/${label}-result.json`, JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
} finally {
  await browser.close();
}
