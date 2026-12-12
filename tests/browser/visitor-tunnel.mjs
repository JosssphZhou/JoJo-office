// Explicit network E2E: opens a short-lived Quick Tunnel, visits it, then stops both processes.
//   node tests/browser/visitor-tunnel.mjs 4748 /tmp/visitor-tunnel-evidence
import { chromium } from 'playwright-core';
import { spawn, spawnSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';

const [port, out] = process.argv.slice(2);
assert.ok(/^\d+$/.test(port ?? '') && out, 'Give a local port and an evidence folder');
await mkdir(out, { recursive: true });
const script = resolve('deploy/visitor-tunnel.sh');
const child = spawn('/bin/bash', [script, '--port', port], { stdio: ['ignore', 'pipe', 'pipe'] });
let output = '';
child.stdout.on('data', (data) => { output += data; });
child.stderr.on('data', (data) => { output += data; });
const closed = new Promise((done, reject) => {
  child.once('error', reject);
  child.once('exit', (code, signal) => done({ code, signal }));
});
let browser;
let stopped;
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
try {
  for (let i = 0; i < 150 && !output.includes('临时访客地址：'); i++) {
    if (child.exitCode !== null) throw new Error(output);
    await pause(1000);
  }
  const url = output.match(/临时访客地址：(https:\/\/[a-z0-9-]+\.trycloudflare\.com)/)?.[1];
  assert.ok(url, output);
  const occupied = spawnSync('/bin/bash', [script, '--port', port], { encoding: 'utf8', timeout: 10000 });
  assert.equal(occupied.status, 1);
  assert.match(occupied.stderr, /端口已占用/);
  browser = await chromium.launch({ headless: true, ...(process.env.OFFICE_BROWSER ? { executablePath: process.env.OFFICE_BROWSER } : { channel: 'chromium' }) });
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1440, height: 900 } });
  await page.goto(url);
  await page.locator('.charsel').waitFor({ timeout: 60000 });
  await page.screenshot({ path: `${out}/01-临时链接首屏.png` });
  await page.locator('.charsel input[type=text]').fill('部署验证访客');
  await page.locator('.charsel button').filter({ hasText: '进入办公室' }).click();
  await page.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'), null, { timeout: 60000 });
  await page.screenshot({ path: `${out}/02-临时链接进楼.png` });
  const state = await page.evaluate(() => ({ url: location.href, secure: isSecureContext, connected: window.__office.net.up, floor: window.__office.store.floor }));
  assert.equal(state.secure, true);
  assert.equal(state.connected, true);
  assert.equal(state.floor, 'herdr-all');
  await writeFile(`${out}/browser.json`, JSON.stringify(state, null, 2));
  console.log('HTTPS, WebSocket, visitor entry and occupied-port protection passed');
} finally {
  await browser?.close();
  if (child.exitCode === null) child.kill('SIGINT');
  stopped = await Promise.race([closed, pause(15000).then(() => null)]);
  await writeFile(`${out}/terminal.txt`, output);
  if (!stopped) {
    child.kill('SIGTERM');
    await closed;
    throw new Error('Ctrl+C cleanup exceeded 15 seconds; sent SIGTERM');
  }
}
assert.equal(stopped.code, 130, 'Ctrl+C should stop the script');
await assert.rejects(fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(1000) }));
await writeFile(`${out}/cleanup.json`, JSON.stringify({ ...stopped, portClosed: true }, null, 2));
console.log('Ctrl+C stopped the server and tunnel; port is closed');
