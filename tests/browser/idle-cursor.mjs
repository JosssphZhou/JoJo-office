// The pointer in fullscreen (features/idlecursor), in a real page: into fullscreen, the mouse rests and the pointer
// over the scene goes; it moves and comes back; an employee's card opens and the pointer stays while it's open;
// its ✕ closes it and the pointer goes again; out of fullscreen it's always there. A headless browser draws no system
// pointer in a screenshot, so each step records the scene's computed `cursor` next to its screenshot.
//   node --import tsx tests/browser/fake-herdr-office.ts <roster.json> 4794 &
//   node tests/browser/idle-cursor.mjs http://127.0.0.1:4794 <evidence dir>
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';

const [base, out] = process.argv.slice(2);
if (!base || !['127.0.0.1', 'localhost'].includes(new URL(base).hostname) || !out) throw new Error('Use a loopback office and an evidence directory');
await mkdir(out, { recursive: true });

const browser = await chromium.launch({ headless: true, args: ['--force-device-scale-factor=2', '--window-size=1440,900'], channel: 'chromium' });
const errors = [];
const steps = [];
try {
  const context = await browser.newContext({ viewport: null, locale: 'zh-CN' });
  await context.addInitScript(() => {
    localStorage.setItem('agent-office.profile', JSON.stringify({ name: '验收', color: '#4f86f7', look: { skin: 2, hair: 1, style: 0 } }));
    localStorage.setItem('agent-office.settings', JSON.stringify({ muted: true, needsYouSound: 'off', notify: false }));
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${base}/?tb=0`);
  await page.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'), null, { timeout: 90000 });
  const welcome = page.locator('.elevator .close');
  if (await welcome.isVisible().catch(() => false)) await welcome.click();
  const floor = await page.evaluate(() => window.__office.store.floors.find((f) => f.name === 'demo-project')?.id);
  await page.evaluate((id) => window.__office.net.send({ t: 'floor.go', floor: id }), floor);
  await page.waitForFunction((id) => window.__office.store.floor === id && window.__office.workerViews.size > 0, floor, { timeout: 60000 });
  await page.waitForTimeout(4000);

  const state = () => page.evaluate(() => {
    const c = window.__office.renderer.domElement;
    return { fullscreen: !!document.fullscreenElement, cursor: getComputedStyle(c).cursor, idle: c.classList.contains('cursor-idle'), windows: document.querySelectorAll('.ui-backdrop, .backdrop').length };
  });
  const step = async (name, shot) => {
    const s = { name, ...(await state()) };
    if (shot) await page.screenshot({ path: `${out}/${shot}.png` });
    steps.push(s);
    console.log(JSON.stringify(s));
    return s;
  };

  // Out of fullscreen the pointer stays however long the mouse rests.
  await page.mouse.move(700, 450);
  await page.waitForTimeout(2600);
  let s = await step('window, resting 2.6 s');
  assert.equal(s.idle, false);
  // Into fullscreen, from a key press (a gesture the browser lets ask for it).
  await page.evaluate(() => window.addEventListener('keydown', (e) => e.code === 'KeyZ' && document.documentElement.requestFullscreen(), { once: true }));
  await page.keyboard.press('KeyZ');
  await page.waitForFunction(() => !!document.fullscreenElement);
  await page.mouse.move(720, 460);
  await page.waitForTimeout(300);
  s = await step('fullscreen, just moved');
  assert.equal(s.idle, false);
  await page.waitForTimeout(2600);
  s = await step('fullscreen, resting 2.6 s', 'fullscreen-scene-no-pointer');
  assert.equal(s.idle, true);
  assert.equal(s.cursor, 'none');
  await page.mouse.move(760, 470);
  s = await step('fullscreen, moved again');
  assert.equal(s.idle, false);

  // An employee's card: walk up beside the first one at the long table, and click their laptop.
  await page.evaluate(() => {
    const o = window.__office;
    const v = [...o.workerViews.values()][0];
    const a = o.world().desks.get(v.deskId).laptopAnchor;
    const p = a.getWorldPosition(a.position.clone());
    o.player.pos.set(p.x + 1.4, 0, p.z + 1.6);
  });
  await page.waitForTimeout(1500);
  const at = await page.evaluate(() => {
    const o = window.__office;
    const v = [...o.workerViews.values()][0];
    const a = o.world().desks.get(v.deskId).laptopAnchor;
    const p = a.getWorldPosition(a.position.clone());
    p.y += 0.15;
    p.project(o.camera);
    return { x: ((p.x + 1) / 2) * innerWidth, y: ((1 - p.y) / 2) * innerHeight };
  });
  await page.mouse.click(at.x, at.y);
  await page.locator('.ui-backdrop, .backdrop').first().waitFor({ timeout: 8000 });
  await page.waitForTimeout(2600);
  s = await step('fullscreen, card open, resting 2.6 s', 'fullscreen-card-pointer');
  assert.ok(s.windows > 0);
  assert.equal(s.idle, false);
  assert.notEqual(s.cursor, 'none');
  steps.push({ name: 'card window', fullscreenAfterOpen: await page.evaluate(() => !!document.fullscreenElement) });
  await page.locator('.ui-backdrop .ui-close, .backdrop .close, .backdrop .ui-close').first().click();
  await page.waitForFunction(() => document.querySelectorAll('.ui-backdrop, .backdrop').length === 0, null, { timeout: 5000 });
  await page.waitForTimeout(2600);
  s = await step('fullscreen, card closed, resting 2.6 s');
  assert.equal(s.idle, true);
  // Out of fullscreen: back for good.
  await page.evaluate(() => document.exitFullscreen());
  await page.waitForFunction(() => !document.fullscreenElement);
  await page.waitForTimeout(2600);
  s = await step('left fullscreen, resting 2.6 s');
  assert.equal(s.idle, false);
  await writeFile(`${out}/idle-cursor.json`, JSON.stringify({ steps, errors }, null, 2));
  assert.deepEqual(errors, [], 'no page errors');
} finally {
  await browser.close();
}
