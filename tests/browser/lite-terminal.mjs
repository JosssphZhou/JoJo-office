// Mobile UI on an isolated local office. Worker and PTY messages are explicit fixtures.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
const [base, out] = process.argv.slice(2);
if (!base || !out || !process.env.OFFICE_TEST_PASSWORD || !['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('Use a disposable local office');
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true, ...(process.env.OFFICE_BROWSER ? { executablePath: process.env.OFFICE_BROWSER } : {}) });
try {
  const context = await browser.newContext({ locale: 'zh-CN', viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  await context.request.post(`${base}/api/login`, { data: { password: process.env.OFFICE_TEST_PASSWORD } });
  await context.addInitScript(() => localStorage.setItem('agent-office.profile', JSON.stringify({ name: 'Mobile fixture', color: '#4f86f7', look: { skin: 2, hair: 1, style: 0 } })));
  const page = await context.newPage(); const sent = [];
  await page.routeWebSocket('**/ws?*', socket => {
    const server = socket.connectToServer();
    server.onMessage(data => {
      const msg = JSON.parse(String(data));
      if (msg.t === 'welcome') msg.workers = [{ id: 'fixture', name: 'Mobile test', kind: 'agent', provider: 'claude', status: 'needs_input', acked: false, deskId: 'desk-1', color: '#4f86f7', createdBy: 'test', createdAt: Date.now(), viewers: [], viewerIds: [], cols: 80, rows: 24 }];
      socket.send(JSON.stringify(msg));
    });
    socket.onMessage(data => {
      const msg = JSON.parse(String(data)); sent.push(msg);
      if (msg.t === 'worker.attach') socket.send(JSON.stringify({ t: 'term.snapshot', workerId: 'fixture', data: 'Fixture terminal ready\r\n', cols: 80, rows: 24 }));
      else if (!msg.t.startsWith('term.') && !msg.t.startsWith('worker.')) server.send(data);
    });
  });
  let release; const gate = new Promise(r => { release = r; }); let requested = 0;
  await page.route('**/assets/terminal-*.js', async route => { requested++; await gate; await route.continue(); });
  await page.goto(`${base}/lite`);
  await page.locator('.lite-worker').waitFor();
  assert.equal(await page.title(), '(1) Agent 办公室');
  assert.equal(await page.locator('.lite-worker.waiting').count(), 1);
  assert.equal(requested, 0, 'terminal code must not load on the mobile first screen');
  const initialBytes = await page.evaluate(() => performance.getEntriesByType('resource').filter(r => r.name.endsWith('.js')).reduce((n,r)=>n+r.decodedBodySize,0));
  assert.ok(initialBytes < 750000, `mobile initial JS: ${initialBytes} bytes`);
  await page.screenshot({ path: `${out}/01-mobile.png` });
  await page.locator('.lite-card').click();
  await page.getByRole('dialog', { name: '加载中…' }).waitFor();
  await page.keyboard.press('Escape');
  release();
  await page.waitForTimeout(500);
  assert.equal(await page.locator('.term').count(), 0, 'cancelled import must never reopen the modal');
  await page.locator('.lite-card').click();
  await page.locator('.term').waitFor();
  await page.getByRole('textbox', { name: '任务说明', exact: true }).fill('hello fixture');
  await page.locator('.term-say button[type=submit]').click();
  await page.waitForTimeout(100);
  assert.ok(sent.some(msg => msg.t === 'worker.prompt' && msg.prompt === 'hello fixture'));
  await page.screenshot({ path: `${out}/02-mobile-terminal.png` });
  await page.locator('.term .close').click();
  assert.equal(await page.locator('.term').count(), 0);
  await writeFile(`${out}/result.json`, JSON.stringify({ initialBytes, requested, checks: ['title', 'waiting marker', 'lazy load', 'cancel import', 'open terminal', 'send prompt fixture', 'close terminal'] }, null, 2));
  console.log(`mobile initial JS ${initialBytes} bytes; cancelled load and terminal prompt passed`);
} finally { await browser.close(); }
