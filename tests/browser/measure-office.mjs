// Disposable loopback server, 27 synthetic in-browser workers; never spawns agents or writes a project.
import { chromium } from 'playwright-core';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const [base, out] = process.argv.slice(2);
if (!base || !out || !process.env.OFFICE_TEST_PASSWORD || !['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('Disposable local office and OFFICE_TEST_PASSWORD required');
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true, ...(process.env.OFFICE_BROWSER ? { executablePath: process.env.OFFICE_BROWSER } : {}) });
const results = [];
let fixtureWorkers = [];
try {
  for (const mode of ['normal', 'terminal', 'lite']) {
    const context = await browser.newContext({ viewport: mode === 'lite' ? { width: 390, height: 844 } : { width: 1000, height: 900 }, deviceScaleFactor: mode === 'lite' ? 3 : 2 });
    await context.request.post(`${base}/api/login`, { data: { password: process.env.OFFICE_TEST_PASSWORD } });
    await context.addInitScript(() => {
      localStorage.setItem('agent-office.profile', JSON.stringify({ name: 'Performance fixture', color: '#4f86f7', look: { skin: 2, hair: 1, style: 0 } }));
      localStorage.setItem('agent-office.settings', JSON.stringify({ muted: true, needsYouSound: 'off', notify: false }));
    });
    const page = await context.newPage();
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    if (mode === 'lite') await page.routeWebSocket('**/ws?*', socket => {
      const server = socket.connectToServer();
      server.onMessage(data => {
        const msg = JSON.parse(String(data));
        if (msg.t === 'welcome') msg.workers = fixtureWorkers;
        socket.send(JSON.stringify(msg));
      });
    });
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable'); await cdp.send('Network.setCacheDisabled', { cacheDisabled: true }); await cdp.send('Performance.enable');
    let bytes = 0; cdp.on('Network.loadingFinished', e => { bytes += e.encodedDataLength; });
    const start = Date.now();
    await page.goto(`${base}${mode === 'lite' ? '/lite' : mode === 'terminal' ? '/?overview&tb=1' : '/?tb=0'}`);
    await page.waitForFunction(mode => mode === 'lite' ? document.querySelectorAll('.lite-worker').length === 27 : window.__office?.net.up && !document.querySelector('#loading'), mode);
    const readyMs = Date.now() - start;
    let fixture = null;
    if (mode !== 'lite') {
      const welcome = page.locator('.elevator .close'); if (await welcome.isVisible()) await welcome.click();
      fixture = await page.evaluate(() => {
        const o = window.__office;
        const desks = [...o.office.desks.values()].filter(d => !d.def.station).slice(0, 27);
        const statuses = ['working', 'needs_input', 'done', 'idle'];
        for (const [i, d] of desks.entries()) o.store.workers.set(`fixture-${i}`, { id: `fixture-${i}`, kind: 'agent', provider: 'claude', deskId: d.def.id, name: `Test ${i+1}`, color: '#4f86f7', status: statuses[i % 4], acked: false, createdBy: 'benchmark', createdAt: Date.now(), cols: 80, rows: 24, viewers: [], viewerIds: [], action: 'edit', task: { name: `Task ${i+1}`, summary: 'Synthetic performance fixture' } });
        o.store.emit('workers');
        o.player.pos.set(8, 0, 7); o.player.camYaw = 0; o.player.lookPitch = -0.08;
        return { requested: desks.length, views: o.workerViews.size };
      });
      assert.equal(fixture.views, 27);
      fixtureWorkers = await page.evaluate(() => [...window.__office.store.workers.values()]);
    }
    await page.waitForTimeout(5000);
    const samples = [];
    for (const moving of mode === 'normal' ? [false, true] : [false]) {
      if (moving) { await page.keyboard.down('KeyW'); await page.waitForFunction(() => window.__office.player.moving); }
      const before = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m => [m.name, m.value]));
      const metrics = await page.evaluate(async ({ mode }) => {
        const o = window.__office;
        let frames = 0, elapsed = 0, draws = 0, tris = 0;
        const original = requestAnimationFrame;
        const autoReset = o?.renderer.info.autoReset;
        if (o) o.renderer.info.autoReset = false;
        const gl = o?.renderer.getContext(), ext = gl?.getExtension('EXT_disjoint_timer_query_webgl2'), queries = [], gpu = [];
        if (o) window.requestAnimationFrame = cb => original.call(window, ts => {
          const frame = o.renderer.info.render.frame;
          o.renderer.info.reset();
          const q = ext ? gl.createQuery() : null;
          if (q) gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
          const start = performance.now(); cb(ts);
          if (q) gl.endQuery(ext.TIME_ELAPSED_EXT);
          if (q && o.renderer.info.render.frame !== frame) queries.push(q); else if (q) gl.deleteQuery(q);
          while (queries.length && gl.getQueryParameter(queries[0], gl.QUERY_RESULT_AVAILABLE)) {
            const query = queries.shift();
            if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) gpu.push(gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6);
            gl.deleteQuery(query);
          }
          if (o.renderer.info.render.frame !== frame) { frames++; elapsed += performance.now() - start; draws += o.renderer.info.render.calls; tris += o.renderer.info.render.triangles; }
        });
        const start = performance.now();
        await new Promise(r => setTimeout(r, 10000));
        window.requestAnimationFrame = original;
        if (o) o.renderer.info.autoReset = autoReset;
        for (const q of queries) gl.deleteQuery(q);
        const seconds = (performance.now() - start) / 1000;
        return { gpuMs: gpu.length ? gpu.reduce((a,b)=>a+b,0)/gpu.length : null, gpuSamples: gpu.length, seconds, frames, fps: frames / seconds, callbackMs: frames ? elapsed / frames : null, draws: frames ? draws / frames : null, triangles: frames ? tris / frames : null, geometry: o?.renderer.info.memory, dpr: o?.renderer.getPixelRatio(), heap: performance.memory?.usedJSHeapSize, focus: document.hasFocus(), hidden: document.hidden, resources: performance.getEntriesByType('resource').map(r => ({ name: new URL(r.name).pathname, bytes: r.decodedBodySize, ms: r.duration })), paint: performance.getEntriesByType('paint').map(p => ({ name: p.name, ms: p.startTime })) };
      }, { mode });
      const after = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m => [m.name, m.value]));
      samples.push({ moving, ...metrics, processCPU: 100 * (after.ProcessTime-before.ProcessTime)/(after.Timestamp-before.Timestamp), scriptCPU: 100 * (after.ScriptDuration-before.ScriptDuration)/(after.Timestamp-before.Timestamp) });
      if (moving) await page.keyboard.up('KeyW');
    }
    assert.deepEqual(errors, []);
    await page.screenshot({ path: `${out}/${mode}.png`, timeout: 20000 });
    const result = { mode, readyMs, bytes, fixture, samples, errors }; results.push(result);
    await writeFile(`${out}/${mode}.json`, JSON.stringify(result, null, 2));
    console.log(JSON.stringify({ mode, readyMs, bytes, fixture, samples: samples.map(({resources, ...s})=>s) }));
    await context.close();
  }
  await writeFile(`${out}/results.json`, JSON.stringify(results, null, 2));
} finally { await browser.close(); }
