// The Settings window in the kit's look, on a disposable loopback office (no workers, invitations or password claims):
//   OFFICE_TEST_PASSWORD=... OFFICE_BROWSER=/path/to/chromium node tests/browser/settings-window.mjs http://127.0.0.1:4710 /tmp/settings-evidence
// It opens Settings, closes it with Esc and with the ✕ (and checks the mouse-look is back each time), moves between the
// categories with the arrow keys, picks a camera view, saves an empty webhook, lists any emoji still in the window's
// text, and takes a light and a dark screenshot of every category.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';

const [base, out] = process.argv.slice(2);
if (!base || !out || !process.env.OFFICE_TEST_PASSWORD || !['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('Provide a disposable loopback office, an output directory and OFFICE_TEST_PASSWORD');
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true, channel: 'chromium', args: ['--force-device-scale-factor=2', '--window-size=1280,947'], ...(process.env.OFFICE_BROWSER ? { executablePath: process.env.OFFICE_BROWSER } : {}) });
const errors = [];
const log = [];
try {
  for (const scheme of ['light', 'dark']) {
    const context = await browser.newContext({ viewport: null, colorScheme: scheme });
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${base}/login?tb=1`);
    await page.locator('#password').fill(process.env.OFFICE_TEST_PASSWORD);
    await page.locator('#submit').click();
    await page.getByRole('textbox', { name: '你的名字', exact: true }).fill('设置窗口测试');
    await page.getByRole('button', { name: /进入办公室/ }).click();
    await page.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'), null, { timeout: 60000 });
    await page.locator('.elevator .close').click().catch(() => {});
    const open = async () => {
      await page.keyboard.press('Tab');
      await page.locator('.menu-item').filter({ hasText: /设置/ }).click();
      await page.locator('.settings-tab').first().waitFor();
    };
    const closed = () => page.waitForFunction(() => !document.querySelector('#modal-root .backdrop, #modal-root .ui-backdrop'));
    const locked = () => page.waitForFunction(() => !!document.pointerLockElement, null, { timeout: 5000 });

    if (scheme === 'light') {
      // Mouse-look only exists in the first-person view.
      await open();
      await page.getByRole('radio', { name: '第一人称' }).click();
      await page.keyboard.press('Escape');
      await closed();
      await page.mouse.click(640, 430);
      await locked();

      await open();
      assert.equal(await page.locator('#modal-root .ui-backdrop').count(), 1);
      assert.equal(await page.locator('#modal-root .backdrop').count(), 0);
      await page.keyboard.press('Escape');
      await closed();
      await locked();
      log.push('Esc closes Settings and the mouse-look is back');

      await open();
      await page.locator('.settings .close').click();
      await closed();
      await locked();
      assert.equal(await page.locator('.ui-close').count(), 0);
      log.push('the ✕ closes Settings and the mouse-look is back');

      await open();
      await page.locator('.settings-tab').first().focus();
      await page.keyboard.press('ArrowDown');
      assert.equal(await page.locator('.settings-tab.on').innerText(), '声音与语音');
      assert.equal(await page.locator('.settings-tab[aria-selected=true]').count(), 1);
      log.push('arrow keys move between categories');

      await page.locator('.settings-tab').first().click();
      const first = page.getByRole('radio', { name: '第一人称' });
      const third = page.getByRole('radio', { name: '第三人称' });
      await third.click();
      assert.equal(await third.getAttribute('aria-checked'), 'true');
      assert.equal(await first.getAttribute('aria-checked'), 'false');
      log.push('a choice row picks one and unpicks the other');

      // The failure path: nothing to save.
      await page.locator('.settings-tab').filter({ hasText: '通知' }).click();
      await page.getByRole('button', { name: '保存' }).first().click();
      assert.equal(await page.evaluate(() => document.activeElement?.tagName), 'INPUT');
      log.push('saving an empty webhook sends focus to its field');
    } else {
      await open();
    }

    const leftovers = [];
    const tabs = await page.locator('.settings-tab').count();
    for (let i = 0; i < tabs; i++) {
      await page.locator('.settings-tab').nth(i).click();
      leftovers.push(...(await page.evaluate(() => [...document.querySelector('.settings').innerText.matchAll(/\p{Extended_Pictographic}[^\n]{0,24}/gu)].map((m) => m[0]))));
      await page.screenshot({ path: `${out}/settings-${scheme}-${i + 1}.png`, animations: 'disabled' });
    }
    if (scheme === 'light') log.push(`emoji left in the window text (sentences that name another window's button): ${JSON.stringify(leftovers)}`);
    await context.close();
  }
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ log, errors }, null, 2));
} finally {
  await browser.close();
}
