// In herdr mode the entries the observer refuses are not shown (not greyed out): hanging a picture (☰ menu, F, the controls help)
// and the four buttons along the bottom of the 2D view. Run it against an office started with `--source herdr` on a loopback port:
//   OFFICE_TEST_PASSWORD=... OFFICE_BROWSER=/path/to/chromium node tests/browser/herdr-entries.mjs http://127.0.0.1:4718 /tmp/herdr-evidence
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';

const [base, out] = process.argv.slice(2);
if (!base || !out || !['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('Provide a loopback herdr office and an output directory');
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true, ...(process.env.OFFICE_BROWSER ? { executablePath: process.env.OFFICE_BROWSER } : {}), args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const errors = [];
const log = [];
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: 'zh-CN', deviceScaleFactor: 2 });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${base}/?3d=1`);
  if (page.url().includes('/login')) {
    await page.locator('#password').fill(process.env.OFFICE_TEST_PASSWORD ?? 'dev');
    await page.locator('#submit').click();
  }
  const name = page.getByRole('textbox', { name: '你的名字', exact: true });
  if (await name.waitFor({ timeout: 15000 }).then(() => true, () => false)) {
    await name.fill('旁观测试');
    await page.getByRole('button', { name: /进入办公室/ }).click();
  }
  await page.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'), null, { timeout: 90000 });
  await page.waitForTimeout(1500);
  const herdr = await page.evaluate(() => window.__office.store.floors.some((f) => f.addedBy === 'herdr'));
  assert.ok(herdr, 'this office is not in herdr mode (no floor comes from herdr)');
  await page.locator('.elevator .close').click().catch(() => {});

  await page.keyboard.press('Tab');
  await page.locator('.hud-menu').waitFor();
  const rows = await page.locator('.hud-menu .menu-item').allInnerTexts();
  assert.ok(rows.some((r) => /设置/.test(r)), 'Settings is gone from the menu');
  assert.ok(rows.some((r) => /搜索/.test(r)) && rows.some((r) => /服务/.test(r)), 'Search and Services stay for now');
  assert.ok(!rows.some((r) => /挂一幅画/.test(r)), `Hang a picture is still in the menu: ${rows.join('|')}`);
  await page.screenshot({ path: `${out}/herdr-菜单.png`, animations: 'disabled' });
  await page.keyboard.press('Escape');
  log.push('☰ menu: no 挂一幅画, 搜索 and 服务 stay');

  await page.keyboard.press('f');
  await page.waitForTimeout(400);
  assert.equal(await page.evaluate(() => window.__office.hanger.active), false, 'F started hanging a picture');
  log.push('F does not start hanging a picture');

  await page.keyboard.press('h');
  await page.locator('.help-grid').waitFor();
  const keys = await page.locator('.help-grid .help-key').allInnerTexts();
  assert.ok(!keys.includes('F'), 'the controls help still lists F');
  assert.ok(keys.includes('Space'), 'the controls help lost its rows');
  await page.keyboard.press('Escape');
  log.push('controls help: no F row');

  const lite = await context.newPage();
  lite.on('pageerror', (e) => errors.push(`lite: ${e.message}`));
  await lite.goto(`${base}/lite`);
  await lite.locator('.lite-nav').waitFor({ state: 'attached' });
  await lite.waitForFunction(() => document.querySelector('.lite-nav')?.classList.contains('hidden'), null, { timeout: 30000 });
  assert.equal(await lite.locator('.lite-nav').isVisible(), false);
  await lite.screenshot({ path: `${out}/herdr-二维视图.png`, animations: 'disabled' });
  log.push('2D view: the four bottom buttons are not shown');
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ log, errors }, null, 2));
} finally {
  await browser.close();
}
