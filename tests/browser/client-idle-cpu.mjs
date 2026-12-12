// Real office data on an isolated loopback server; never sends worker commands.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
const [base, out] = process.argv.slice(2);
if (!base || !out || !process.env.OFFICE_TEST_PASSWORD || !['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('Isolated loopback office, output directory and OFFICE_TEST_PASSWORD required');
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true, ...(process.env.OFFICE_BROWSER ? { executablePath: process.env.OFFICE_BROWSER } : {}), args: ['--use-gl=angle', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--force-device-scale-factor=2'] });
const results = [];
try {
  for (const mode of ['no-webgl', 'third', 'overview', 'explicit']) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
    await context.request.post(`${base}/api/login`, { data: { password: process.env.OFFICE_TEST_PASSWORD } });
    await context.addInitScript(({ mode, floor }) => {
      localStorage.setItem('agent-office.profile', JSON.stringify({ name: 'CPU check', color: '#4f86f7', look: { skin: 2, hair: 1, style: 0 } }));
      localStorage.setItem('agent-office.settings', JSON.stringify({ view: 'third', muted: true, notify: false, needsYouSound: 'off' }));
      localStorage.setItem('agent-office.floor', floor);
      localStorage.setItem('agent-office.quality', 'high');
      if (mode === 'no-webgl') {
        const get = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (type, ...args) { return type.startsWith('webgl') ? null : get.call(this, type, ...args); };
      }
    }, { mode, floor: process.env.OFFICE_TEST_FLOOR ?? 'herdr-all' });
    const page = await context.newPage();
    await page.goto(`${base}/?tb=0${mode === 'overview' ? '&overview' : mode === 'explicit' ? '&overview&fps=30' : ''}`);
    if (mode === 'no-webgl') {
      await page.waitForURL('**/lite?why=webgl');
      await page.waitForFunction(() => document.querySelectorAll('.lite-worker').length > 0);
      await page.screenshot({ path: `${out}/failure-webgl-lite.png` });
      results.push({ mode, url: page.url(), workers: await page.locator('.lite-worker').count() });
    } else {
      await page.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'));
      const close = page.locator('.elevator .close'); if (await close.isVisible()) await close.click();
      if (mode === 'third') await page.evaluate(() => { const o = window.__office; o.player.pos.set(8, 0, 7); o.player.camYaw = 0; o.player.lookPitch = -0.08; });
      await page.waitForTimeout(20000);
      const sample = () => page.evaluate(async () => {
        const o = window.__office, start = performance.now(), render = o.renderer.render;
        let frames = 0, outlines = 0;
        o.renderer.render = function (scene, camera) {
          if (scene === o.scene) {
            if (this.shadowMap.enabled) frames++;
            else outlines++;
          }
          return render.call(this, scene, camera);
        };
        try { await new Promise(resolve => setTimeout(resolve, 4000)); }
        finally { o.renderer.render = render; }
        return { fps: frames / ((performance.now() - start) / 1000), frames, outlines, focused: document.hasFocus(), hidden: document.hidden, dpr: o.renderer.getPixelRatio(), shadow: o.renderer.shadowMap.enabled, position: o.player.pos.toArray(), workers: o.workerViews.size };
      });
      const idle = await sample();
      assert.equal(idle.dpr, 2); assert.equal(idle.shadow, true); assert.ok(idle.workers > 0);
      assert.equal(idle.focused, true); assert.equal(idle.hidden, false);
      assert.ok(idle.outlines >= idle.frames - 1, JSON.stringify(idle));
      // A cadence cap is an upper bound; shared GPU load cannot guarantee a minimum. Standing still in the
      // ordinary view is drawn as when moving (FramePacer), not at the overview's 8.
      assert.ok(idle.frames > 0 && idle.fps <= (mode === 'explicit' ? 31 : mode === 'third' ? 61 : 9), JSON.stringify({ mode, idle }));
      if (mode === 'third') assert.ok(idle.fps > 9, JSON.stringify({ mode, idle }));
      await page.screenshot({ path: `${out}/${mode}-idle.png` });
      if (mode === 'third') {
        await page.keyboard.down('KeyW');
        await page.waitForFunction(() => window.__office.player.moving);
        const active = await sample();
        await page.screenshot({ path: `${out}/third-moving.png` });
        await page.keyboard.up('KeyW');
        // Check real movement here; the regression test verifies the requested 60 FPS policy.
        // Report achieved FPS without assuming spare capacity on a shared host.
        assert.ok(active.frames > 0 && active.fps <= 61, JSON.stringify({ idle, active }));
        assert.notDeepEqual(active.position, idle.position);
        await page.waitForTimeout(3500);
        const settled = await sample(); assert.ok(settled.fps > 9 && settled.fps <= 61, JSON.stringify(settled));
        await page.screenshot({ path: `${out}/third-settled.png` });
        results.push({ mode, idle, active, settled });
      } else results.push({ mode, idle });
    }
    console.log(JSON.stringify(results.at(-1)));
    await writeFile(`${out}/e2e.json`, JSON.stringify(results, null, 2));
    await context.close();
  }
  await writeFile(`${out}/e2e.json`, JSON.stringify(results, null, 2));
  console.log(JSON.stringify(results));
} finally { await browser.close(); }
