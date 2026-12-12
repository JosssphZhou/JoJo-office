// Isolated live Herdr test session only (see card-terminal.mjs). The test pane runs Claude Code or Codex
// (OFFICE_TEST_AGENT, default claude) in a scratch folder; an image is pasted from the clipboard and dropped
// as a file into the card's terminal and into the full-size terminal, and the agent must show [Image #n].
// ASK=1 also asks the agent what the picture says (a real model call).
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
const [base, out, imageFile] = process.argv.slice(2);
if (base !== 'http://127.0.0.1:4707' || !out || !imageFile || !process.env.OFFICE_TEST_SESSION) throw new Error('Use the isolated server on 4707, OFFICE_TEST_SESSION, an evidence directory and an image file');
const session = process.env.OFFICE_TEST_SESSION;
const paneId = process.env.OFFICE_TEST_PANE || 'w2:p1';
const herdr = (...args) => execFileSync('herdr', ['--session', session, ...args], { encoding: 'utf8' });
const visible = () => herdr('pane', 'read', paneId, '--source', 'visible');
const image = (await readFile(imageFile)).toString('base64');
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true, channel: 'chromium' });
let page;
const results = {};
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
  await context.addInitScript(() => {
    localStorage.setItem('agent-office.profile', JSON.stringify({ name: '图片验证', color: '#4f86f7', look: { skin: 2, hair: 1, style: 0 } }));
    localStorage.setItem('agent-office.settings', JSON.stringify({ muted: true, notify: false, view: 'third' }));
  });
  page = await context.newPage();
  page.setDefaultTimeout(15000);
  const errors = [], sent = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('websocket', ws => ws.on('framesent', e => { try { const m = JSON.parse(e.payload); if (m.t === 'live.image') sent.push({ seq: m.seq, last: m.last, mime: m.mime }); } catch {} }));
  await page.goto(base);
  await page.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading') && window.__office.store.workers.size === 1);
  const workerId = await page.evaluate(() => [...window.__office.store.workers.keys()][0]);
  await page.evaluate(id => {
    const o = window.__office, d = o.plan().byId.get(o.store.workers.get(id).deskId), back = d.rotY + Math.PI;
    o.player.pos.set(d.x + Math.sin(back) * 3.2, 0, d.z + Math.cos(back) * 3.2);
    o.player.camYaw = back; o.player.lookPitch = -.1; o.player.camDist = 5; o.player.camPitch = .3;
  }, workerId);
  await page.waitForTimeout(700);
  const head = await page.evaluate(id => {
    const o = window.__office, v = o.workerViews.get(id), p = v.model.root.getWorldPosition(new v.model.root.position.constructor());
    p.y += .9; p.project(o.camera);
    const r = document.querySelector('canvas').getBoundingClientRect();
    return { x: r.left + (p.x + 1) / 2 * r.width, y: r.top + (1 - p.y) / 2 * r.height };
  }, workerId);
  await page.mouse.click(head.x, head.y);
  await page.locator('.staff-card .live-view[data-ready="true"]').waitFor();
  // 1. The system clipboard holds a screenshot; Cmd/Ctrl+V in the card's terminal (after a click in, which turns typing on).
  await page.evaluate(async b64 => {
    const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': new Blob([bytes], { type: 'image/png' }) })]);
  }, image);
  await page.locator('.staff-term .xterm-screen').click();
  await page.keyboard.press('ControlOrMeta+V');
  await page.waitForFunction(() => document.querySelector('.staff-term .live-view')?.screenText().includes('[Image #1]'));
  assert.match(visible(), /\[Image #1\]/);
  await page.screenshot({ path: `${out}/01-card-pasted.png` });
  // 2. A dropped image file.
  await page.evaluate(async b64 => {
    const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
    const dt = new DataTransfer(); dt.items.add(new File([bytes], 'dropped.png', { type: 'image/png' }));
    document.querySelector('.staff-term .live-host').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, image);
  await page.waitForFunction(() => document.querySelector('.staff-term .live-view')?.screenText().includes('[Image #2]'));
  await page.screenshot({ path: `${out}/02-card-dropped.png` });
  // 3. Something that is not an image, and a file that claims to be one.
  await page.evaluate(async () => {
    const dt = new DataTransfer(); dt.items.add(new File(['<svg/>'], 'x.svg', { type: 'image/svg+xml' }));
    document.querySelector('.staff-term .live-host').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  });
  await page.locator('.toast', { hasText: /PNG|图片/ }).first().waitFor();
  await page.evaluate(async () => {
    const dt = new DataTransfer(); dt.items.add(new File(['#!/bin/sh\necho hi, not a picture at all\n'], 'fake.png', { type: 'image/png' }));
    document.querySelector('.staff-term .live-host').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  });
  await page.waitForTimeout(800);
  assert.ok(!/\[Image #3\]/.test(visible()), 'a fake image is not pasted');
  await page.screenshot({ path: `${out}/03-refused.png` });
  // 4. The full-size terminal takes the same paste.
  // The card has no way to the window any more: closed by its ✕, and the desk's laptop clicked instead.
  await page.locator('.staff-card .close').click();
  await page.locator('.staff-card').waitFor({ state: 'detached' });
  await page.evaluate(() => window.__office.player.unlock?.());
  const screen = await page.evaluate(id => {
    const o = window.__office, l = o.workerViews.get(id).laptop.root, p = l.getWorldPosition(l.position.clone());
    o.camera.updateMatrixWorld(); p.y += .15; p.project(o.camera);
    const r = document.querySelector('canvas').getBoundingClientRect();
    return { x: r.left + (p.x + 1) / 2 * r.width, y: r.top + (1 - p.y) / 2 * r.height };
  }, workerId);
  await page.mouse.click(screen.x, screen.y);
  await page.locator('.live-terminal .live-view[data-ready="true"]').waitFor();
  await page.locator('.live-terminal .xterm-screen').click();
  await page.keyboard.press('ControlOrMeta+V');
  await page.waitForFunction(() => document.querySelector('.live-terminal .live-view')?.screenText().includes('[Image #3]'));
  await page.screenshot({ path: `${out}/04-full-pasted.png` });
  results.sent = sent;
  if (process.env.ASK) {
    await page.keyboard.insertText('What text is written in the first image? Answer with just that text.');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('.live-terminal .live-view')?.screenText().includes('ZEBRA 7431') && /(⏺|•|›).*ZEBRA/.test(document.querySelector('.live-terminal .live-view').screenText()), null, { timeout: 120000 }).catch(() => {});
    results.asked = visible();
    await page.screenshot({ path: `${out}/05-agent-answered.png` });
  }
  results.errors = errors;
  assert.deepEqual(errors, []);
  await writeFile(`${out}/browser.json`, JSON.stringify(results, null, 2));
} catch (e) { await page?.screenshot({ path: `${out}/failure.png` }).catch(() => {}); throw e; } finally { await browser.close(); }
