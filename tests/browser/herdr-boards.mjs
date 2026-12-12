// The PR board and the issues board on the wall in a herdr floor: they show the board robots' list (GET /boardbots),
// and leave unavailable or empty content blank. Run against a disposable loopback office:
//   OFFICE_TEST_PASSWORD=... node tests/browser/herdr-boards.mjs http://127.0.0.1:4719 <output dir> [zh-CN|en]
// The floor is made a herdr floor in the browser (its `addedBy`) and /boardbots is answered by the script: simulated data, no pane is read.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';

const [base, output, locale = 'zh-CN'] = process.argv.slice(2);
if (!base || !output || !process.env.OFFICE_TEST_PASSWORD || !['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('Provide a disposable loopback office, an output directory and OFFICE_TEST_PASSWORD');
await mkdir(output, { recursive: true });
const now = new Date().toISOString();
const ANSWERS = {
  rows: (kind) => ({ state: 'ok', source: 'github', from: 'acme/app', readAt: Date.now(), rows: kind === 'pulls'
    ? [1, 2, 3].map((n) => ({ number: 40 + n, title: `Fix the ${['login', 'build', 'cache'][n - 1]}`, author: 'ada', branch: `fix/${n}`, draft: n === 3, checks: ['pass', 'fail', 'pending'][n - 1], updatedAt: now, url: `https://github.com/acme/app/pull/${40 + n}` }))
    : [1, 2, 3, 4].map((n) => ({ id: `#${10 + n}`, title: `Issue number ${10 + n}`, author: 'bo', labels: ['bug'], updatedAt: now, url: `https://github.com/acme/app/issues/${10 + n}` })) }),
  unconnected: () => ({ state: 'unconnected', why: 'no-repo', rows: [], readAt: 0 }),
  failed: () => ({ state: 'failed', error: 'failed', rows: [], readAt: 0 }),
};
const browser = await chromium.launch({ headless: true, args: ['--force-device-scale-factor=2', '--window-size=1280,887'], ...(process.env.OFFICE_BROWSER ? { executablePath: process.env.OFFICE_BROWSER } : { channel: 'chromium' }) });
try {
  for (const mode of ['rows', 'unconnected', 'failed']) {
    const context = await browser.newContext({ viewport: null, locale });
    await context.request.post(`${base}/api/login`, { data: { password: process.env.OFFICE_TEST_PASSWORD } });
    await context.addInitScript(() => {
      localStorage.setItem('agent-office.profile', JSON.stringify({ name: 'Demo Boss', color: '#4f86f7', look: { skin: 2, hair: 1, style: 0 } }));
      localStorage.setItem('agent-office.settings', JSON.stringify({ muted: true, needsYouSound: 'off', notify: false }));
      window.__drawn = [];
      window.__boardText = new WeakMap();
      const fill = CanvasRenderingContext2D.prototype.fillText;
      CanvasRenderingContext2D.prototype.fillText = function (t, ...r) {
        window.__drawn.push(String(t));
        let texts=window.__boardText.get(this.canvas);
        if(!texts)window.__boardText.set(this.canvas,texts=new Set());
        texts.add(String(t));return fill.call(this, t, ...r);
      };
    });
    const asked = [];
    await context.route('**/boardbots?*', (route) => {
      const url = new URL(route.request().url());
      asked.push(`${url.searchParams.get('kind')}@${url.searchParams.get('floor')}`);
      if (mode === 'failed') return route.fulfill({ status: 500, body: 'no' });
      return route.fulfill({ json: ANSWERS[mode](url.searchParams.get('kind')) });
    });
    const page = await context.newPage();
    await page.goto(`${base}/?tb=0`);
    await page.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'), null, { timeout: 60000 });
    const welcome = page.locator('.elevator .close');
    if (await welcome.isVisible()) await welcome.click();
    await page.evaluate(() => {
      const o = window.__office;
      o.store.floors = o.store.floors.map((f) => ({ ...f, addedBy: 'herdr' }));
      o.store.emit('floors');
      o.view = 'first';
      o.player.view = 'first';
      o.player.pos.set(-7.8, 0, -6);
      o.player.camYaw = Math.atan2(-7.8 - -7.8, -6 - -11.7);
      o.player.lookPitch = Math.atan2(1.8 - 1.6, 5.7);
      window.__drawn.length = 0;
    });
    await page.waitForTimeout(2500);
    await page.screenshot({ path: `${output}/${locale}-boards-${mode}.png` });
    const boardTexts = await page.evaluate(() => ['issues','pulls'].map(kind => [...(window.__boardText.get(window.__office.office.boardMeshes[kind].material.map.image)??[])]));
    const drawn = boardTexts.flat();
    assert.ok(asked.some((a) => a.startsWith('pulls@')) && asked.some((a) => a.startsWith('issues@')), `the walls asked /boardbots: ${asked}`);
    assert.ok(!drawn.some((t) => /git repository/i.test(t)), 'no English git error on the walls');
    if (mode === 'rows') assert.ok(drawn.some((t) => /Fix the login/.test(t)) && drawn.some((t) => /Issue number 11/.test(t)), 'the robots\' rows are on the walls');
    else assert.deepEqual(boardTexts, [[],[]], `empty walls stay blank (${mode})`);
    console.log(mode, 'ok', asked.length, 'requests');
    await context.close();
  }
} finally {
  await browser.close();
}
