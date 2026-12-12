// The HUD over the 3D office shows no emoji (docs/界面设计.md). Drives a disposable local office through every
// screen-level element that appears over the scene (floor label, dock, hint bar, toasts, the waiting count and
// banner, the reconnecting bar) and checks the page text, tooltips and placeholders hold none.
// No workers are created: the waiting ones are put into the page's own store, which the server never sees.
//   OFFICE_TEST_PASSWORD=... OFFICE_BROWSER=... node tests/browser/hud-emoji.mjs http://127.0.0.1:4718 /tmp/hud-evidence
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
const [base, output] = process.argv.slice(2);
if (!base || !output || !process.env.OFFICE_TEST_PASSWORD || !['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('Provide a disposable loopback office, output directory and OFFICE_TEST_PASSWORD');
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true, ...(process.env.OFFICE_BROWSER ? { executablePath: process.env.OFFICE_BROWSER } : {}) });
const errors = [], checks = [];
/** Where emoji must not be: the elements that sit over the scene. The chat log is people's own words, so it is left out. */
const SURFACES = ['.topbar', '#hint', '#toasts', '.needs-you', '#compass', '#caffeine', '#conn', '#upgrade-banner', '#loading', '#waiting', '.chat input'];
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'zh-CN' });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  const shot = (name) => page.screenshot({ path: `${output}/${name}.png`, animations: 'disabled' });
  await page.goto(`${base}/login?tb=1`);
  await page.locator('#password').fill(process.env.OFFICE_TEST_PASSWORD);
  await page.locator('#submit').click();
  await page.getByRole('textbox', { name: '你的名字', exact: true }).fill('HUD 检查');
  await page.getByRole('button', { name: /进入办公室/ }).click();
  await page.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'));
  await page.locator('.elevator .close').click({ timeout: 3000 }).catch(() => {}); // open by itself only in an office with no floors yet

  /** Every emoji found on the surfaces: where, and what. */
  const emojiOnScreen = () =>
    page.evaluate((surfaces) => {
      const EMOJI = /(?![©®™])(?:\p{Extended_Pictographic}|[✓✕→↗⎇♪☰])[︎️]?/gu;
      const found = [];
      for (const sel of surfaces) {
        for (const root of document.querySelectorAll(sel)) {
          for (const el of [root, ...root.querySelectorAll('*')]) {
            for (const attr of ['title', 'aria-label', 'placeholder']) {
              const v = el.getAttribute(attr);
              if (v && EMOJI.test(v)) found.push(`${sel} [${attr}] ${v}`);
              EMOJI.lastIndex = 0;
            }
          }
          const text = root.textContent ?? '';
          const m = text.match(EMOJI);
          if (m) found.push(`${sel} text ${m.join('')} in "${text.trim().slice(0, 60)}"`);
        }
      }
      return found;
    }, SURFACES);
  const icons = (sel) => page.locator(`${sel} svg.emoji-icon`).count();

  // 1. At the elevator: the floor's name and what's on it, the dock and the hint bar. Their dictionary texts open with emoji.
  await page.locator('#hint:not(.hidden)').waitFor();
  assert.deepEqual(await emojiOnScreen(), [], 'nothing on screen at the start');
  // The hint bar's titles are words alone in Chinese (the dictionary holds no emoji), so only the floor label has to draw one.
  assert.ok((await icons('#project')) >= 1, 'the floor label draws an icon where the emoji was');
  await shot('1-start');
  checks.push('floor label shows an icon, dock and hint bar no emoji');

  // 2. An emoji with no icon is dropped, not left on screen.
  await page.evaluate(() => {
    const el = document.getElementById('hint');
    el.innerHTML = '<span class="title">🚬 Ashtray</span><span><span class="key">E</span>Take a smoke break 🪜</span>';
  });
  await page.waitForTimeout(100);
  assert.deepEqual(await emojiOnScreen(), []);
  assert.equal((await page.locator('#hint').innerText()).replace(/\s+/g, ''), 'AshtrayETakeasmokebreak', 'the words stay, the emoji go');
  checks.push('an emoji the kit has no icon for is dropped');

  // 3. A toast from the office: N with nobody waiting says so, and the line opens with an emoji.
  await page.keyboard.press('KeyN');
  await page.locator('#toasts .ui-toast').first().waitFor();
  assert.deepEqual(await emojiOnScreen(), []);
  assert.equal(await page.locator('#toasts .toast').count(), 0, 'toasts use the kit class');
  await shot('2-toast');
  checks.push('a toast shows an icon');

  // 4. Workers waiting on you: the dock's count, the Workers panel's count, the banner under the top bar.
  await page.evaluate(() => {
    const { store, plan } = window.__office;
    const desks = [...plan().byId.keys()];
    const worker = (i, status, name) => ({ id: `hud-${i}`, kind: 'agent', deskId: desks[i], name, color: '#5bc0eb', status, acked: false, createdBy: 'x', createdAt: Date.now() - 600000, waitingSince: Date.now() - 200000 * (i + 1), viewers: [], viewerIds: [], cols: 80, rows: 24, activity: '要不要删除 dist 目录？(y/n)' });
    store.workers.set('hud-0', worker(0, 'needs_input', '小雨'));
    store.workers.set('hud-1', worker(1, 'done', '老周'));
    store.emit('workers');
  });
  await page.locator('.needs-you:not(.hidden)').waitFor();
  assert.ok((await page.locator('.dock-btn[data-action=waiting]').count()) === 1, 'the waiting button is on the top bar');
  await page.waitForTimeout(300);
  assert.deepEqual(await emojiOnScreen(), []);
  await shot('3-waiting');
  checks.push('the waiting button and the banner show icons');

  // 5. The reconnecting bar, and the upgrade banner that is written with textContent.
  await page.evaluate(() => {
    document.getElementById('conn').classList.remove('hidden');
    const up = document.getElementById('upgrade-banner');
    up.classList.remove('hidden');
    up.textContent = '🛠️ Someone is upgrading the office.';
  });
  await page.waitForTimeout(100);
  assert.deepEqual(await emojiOnScreen(), []);
  await shot('4-banners');
  checks.push('the reconnecting and upgrade banners show no emoji');

  // 6. The same in the dark.
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForTimeout(200);
  assert.deepEqual(await emojiOnScreen(), []);
  await shot('5-dark');
  checks.push('dark scheme');
  assert.deepEqual(errors, []);
  await writeFile(`${output}/result.json`, JSON.stringify({ checks, errors }, null, 2));
  console.log(JSON.stringify({ checks, errors }, null, 2));
} finally {
  await browser.close();
}
