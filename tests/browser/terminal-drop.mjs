// Real terminal UI and browser drag events; only the worker transport and upload are fixtures.
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import assert from 'node:assert/strict';
const server = await createServer({ server: { host: '127.0.0.1', port: 0 } });
await server.listen();
const base = server.resolvedUrls.local[0];
const browser = await chromium.launch({ headless: true, ...(process.env.OFFICE_BROWSER ? { executablePath: process.env.OFFICE_BROWSER } : {}) });
try {
  for (const locale of ['zh-CN', 'en']) {
    const page = await browser.newPage();
    await page.route('**/__drop-test', route => route.fulfill({ contentType: 'text/html', body: '<div id="modal-root"></div><div id="toasts"></div>' }));
    await page.route('**/api/term/drop?*', route => route.fulfill({ json: { path: '/tmp/test-dropped.txt' } }));
    await page.goto(`${base}__drop-test`);
    await page.evaluate(async locale => {
      localStorage.setItem('agent-office.language', locale);
      const { store } = await import('/state/index.ts');
      const { openTerminal, routeTerminalMessage } = await import('/ui/terminal-loader.ts');
      store.workers.set('fixture', { id: 'fixture', name: 'Test worker', kind: 'agent', provider: 'claude', status: 'working', color: '#336699', deskId: 'desk-1', viewerIds: [] });
      window.sent = [];
      openTerminal({ send: msg => window.sent.push(msg) }, 'fixture');

    }, locale);
    await page.waitForFunction(() => window.sent.some(msg => msg.t === 'worker.attach'));
    await page.evaluate(async () => {
      const { routeTerminalMessage } = await import('/ui/terminal-loader.ts');
      routeTerminalMessage({ t: 'term.snapshot', workerId: 'fixture', cols: 80, rows: 24, data: '' });
    });
    const result = await page.evaluate(() => {
      const target = document.querySelector('.backdrop');
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File(['fixture'], 'test.txt', { type: 'text/plain' }));
      const result = {};
      for (const type of ['dragenter', 'dragover', 'drop']) {
        const event = new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer });
        target.dispatchEvent(event);
        result[type] = event.defaultPrevented;
      }
      return result;
    });
    assert.deepEqual(result, { dragenter: true, dragover: true, drop: true }, `${locale}: files must never navigate away`);
    await page.waitForFunction(() => window.sent.some(msg => msg.t === 'term.input' && msg.data.includes('test-dropped.txt')));
    assert.equal(new URL(page.url()).pathname, '/__drop-test');
    await page.close();
    console.log(`${locale}: drag prevented navigation and inserted uploaded path`);
  }
} finally { await browser.close(); await server.close(); }
