// The office as it was, next to the visitor office (tests/browser/visitor.mjs): started the usual way
// from the same checkout, it is not a visitor office (no flag in its page, no tag in the corner, every
// menu entry, all four settings panes), and it has the same voice settings. Run it against the
// simulated herdr office, which reads and writes no real pane:
//   node --import tsx tests/browser/fake-herdr-office.ts /tmp/roster.json 4739 &
//   node tests/browser/visitor-compare.mjs http://127.0.0.1:4739 /tmp/visitor-evidence
// (the roster is a list like [{"name":"dev-a","status":"working"},{"name":"dev-b","status":"blocked"}]).
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
const [base, out] = process.argv.slice(2);
if (!base || !out || !['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('Give a local office and a folder for the screenshots');
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true, ...(process.env.OFFICE_BROWSER ? { executablePath: process.env.OFFICE_BROWSER } : { channel: 'chromium' }) });
const facts = {};
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN', deviceScaleFactor: 1 });
  await context.addInitScript(() => {
    localStorage.setItem('agent-office.profile', JSON.stringify({ name: '对照', color: '#4f86f7', look: { skin: 2, hair: 1, style: 0 } }));
    const s = JSON.parse(localStorage.getItem('agent-office.settings') ?? '{}');
    localStorage.setItem('agent-office.settings', JSON.stringify({ ...s, needsYouSound: 'off' }));
  });
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${base}/?overview`);
  await page.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'), null, { timeout: 90000 });
  // The floor with the most employees: the simulated roster's project.
  const floor = await page.evaluate(() => [...window.__office.store.floors].sort((a, b) => b.workers - a.workers)[0]?.id);
  if (floor) {
    await page.evaluate((f) => window.__office.net.send({ t: 'floor.go', floor: f }), floor);
    await page.waitForFunction((f) => window.__office.store.floor === f, floor);
  }
  await page.waitForTimeout(6000);
  facts.page = await page.evaluate(() => ({
    visitorFlag: window.__OFFICE_VISITOR__ ?? null,
    visitorTag: !!document.querySelector('.visitor-tag'),
    features: window.__OFFICE_FEATURES__,
    floors: window.__office.store.floors.map((f) => [f.name, f.workers]),
    workers: [...window.__office.store.workers.values()].map((w) => [w.name, w.status, w.deskId]),
  }));
  assert.equal(facts.page.visitorFlag, null, 'the page is not told it is a visitor office');
  assert.equal(facts.page.visitorTag, false);
  await page.screenshot({ path: `${out}/31-普通模式对照-俯视.png` });

  await page.goto(`${base}/`);
  await page.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'), null, { timeout: 90000 });
  await page.waitForTimeout(2500);
  await page.keyboard.press('Tab');
  await page.waitForTimeout(600);
  facts.menu = (await page.locator('.menu-item').allInnerTexts()).map((t) => t.split('\n').filter(Boolean)[0]);
  for (const entry of ['服务', '白板', '搜索', '共享屏幕', '二维视图']) assert.ok(facts.menu.some((t) => t.includes(entry)), `the menu has ${entry}, which the visitor office leaves out`);
  await page.locator('.menu-item').filter({ hasText: '设置' }).first().click();
  await page.waitForTimeout(800);
  facts.settingsPanes = await page.locator('.settings-tab').allInnerTexts();
  assert.equal(facts.settingsPanes.length, 4, 'all four settings panes (the visitor office has two)');
  await page.locator('.settings-tab').filter({ hasText: '声音' }).first().click();
  await page.waitForTimeout(800);
  await page.locator('.voice-setting').scrollIntoViewIfNeeded();
  await page.waitForTimeout(600);
  facts.voiceSetting = (await page.locator('.voice-setting').innerText()).replace(/\s*\n\s*/g, ' | ');
  for (const part of ['麦克风', '说话方式', '按键说话', '自由说话', '说话键', '关闭麦克风']) assert.ok(facts.voiceSetting.includes(part), `the voice settings have ${part}`);
  await page.screenshot({ path: `${out}/32-普通模式对照-同一套语音设置.png` });
  assert.deepEqual(errors, [], 'no page errors');
} finally {
  await writeFile(`${out}/normal-mode.json`, JSON.stringify({ base, at: new Date().toISOString(), ...facts }, null, 2));
  await browser.close();
}
console.log(JSON.stringify(facts, null, 1));
