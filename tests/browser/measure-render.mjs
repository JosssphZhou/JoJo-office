// Comparable draw-loop measurements for old and new built clients, with no simulated workers.
// OFFICE_TEST_PASSWORD=... OFFICE_BROWSER=... node tests/browser/measure-render.mjs URL OUTPUT.json
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
const [url, output] = process.argv.slice(2);
if (!url || !output || !process.env.OFFICE_TEST_PASSWORD || !['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) throw new Error('Use a disposable local office and supply OFFICE_TEST_PASSWORD');
const browser = await chromium.launch({ headless: true, ...(process.env.OFFICE_BROWSER ? { executablePath: process.env.OFFICE_BROWSER } : {}) });
try {
  const page = await browser.newPage({ viewport: { width: 760, height: 895 }, deviceScaleFactor: 3 });
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await page.request.post(new URL('/api/login', url).href, { data: { password: process.env.OFFICE_TEST_PASSWORD } });
  await page.goto(url); await page.waitForFunction(() => !!window.__office);
  await page.evaluate(() => {
    const o = window.__office;
    localStorage.setItem('agent-office.profile', JSON.stringify({ name: '性能验证', color: '#4f86f7', look: o.store.profile.look }));
  });
  await page.reload(); await page.waitForFunction(() => !!window.__office?.net.up);
  await page.waitForTimeout(8500);
  const welcome = page.locator('.elevator .close');
  if (await welcome.isVisible()) await welcome.click();
  await page.waitForFunction(() => !document.querySelector('#modal-root .backdrop'));
  // Hold the scene and initial viewpoint equal across revisions; no workers are fabricated.
  await page.evaluate(() => { const p = window.__office.player; p.pos.set(8, 0, 7); p.camYaw = 0; p.lookPitch = -0.08; });
  await page.waitForTimeout(2500);
  const session = await page.context().newCDPSession(page); await session.send('Performance.enable');
  const measurements = [];
  for (const mode of ['idle', 'active']) {
    if (mode === 'active') {
      await page.keyboard.down('KeyW');
      await page.waitForFunction(() => window.__office.player.moving);
    }
    const before = await session.send('Performance.getMetrics');
    const values = await page.evaluate(async () => {
      const r = window.__office.renderer, original = window.requestAnimationFrame;
      const gl = r.getContext(), debug = gl.getExtension('WEBGL_debug_renderer_info');
      const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'), queries = [];
      const gpuTimes = [];
      let count = 0, cpu = 0, callbacks = 0; const times = [], starts = [];
      window.requestAnimationFrame = (cb) => original.call(window, (ts) => {
        callbacks++;
        const before = r.info.render.frame, query = ext ? gl.createQuery() : null;
        if (query) gl.beginQuery(ext.TIME_ELAPSED_EXT, query);
        const start = performance.now(); cb(ts); const spent = performance.now() - start;
        if (query) gl.endQuery(ext.TIME_ELAPSED_EXT);
        if (r.info.render.frame !== before) { count++; starts.push(start); cpu += spent; times.push(spent); if (query) queries.push(query); }
        else if (query) gl.deleteQuery(query);
        while (queries.length && gl.getQueryParameter(queries[0], gl.QUERY_RESULT_AVAILABLE)) {
          const q = queries.shift();
          if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) gpuTimes.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
          gl.deleteQuery(q);
        }
      });
      const start = performance.now(); await new Promise((r) => setTimeout(r, 10000));
      window.requestAnimationFrame = original;
      times.sort((a, b) => a - b);
      const duration = performance.now() - start;
      for (const q of queries) gl.deleteQuery(q);
      return { callbacks, moving: window.__office.player.moving, enabled: window.__office.player.enabled, intervals: starts.slice(1).map((v,i) => Math.round(v-starts[i])), controlledStart: { x: 8, y: 0, z: 7, yaw: 0 }, duration, frames: count, fps: count * 1000 / duration, cpuFrameMs: cpu / count, cpuP95Ms: times[Math.floor(times.length * .95)],
        canvas: [r.domElement.width, r.domElement.height], dpr: devicePixelRatio, visible: document.visibilityState, focused: document.hasFocus(),
        gpu: debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
        gpuTimerSupported: !!ext, gpuSamples: gpuTimes.length, gpuFrameMs: gpuTimes.length ? gpuTimes.reduce((a,b) => a+b, 0) / gpuTimes.length : null };
    });
    const after = await session.send('Performance.getMetrics');
    measurements.push({ mode, values, before, after });
    if (mode === 'active') await page.keyboard.up('KeyW');
  }
  assert.deepEqual(errors, []);
  await page.screenshot({ path: output.replace(/\.json$/, '.png') });
  await writeFile(output, JSON.stringify({ url, measurements, errors }, null, 2));
  console.log(JSON.stringify({ measurements: measurements.map(({ mode, values }) => ({ mode, ...values })), errors }, null, 2));
} finally { await browser.close(); }
