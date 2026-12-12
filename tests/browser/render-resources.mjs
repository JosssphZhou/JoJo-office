// Real WebGL allocations and furniture geometry, with no office server or agent process.
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import assert from 'node:assert/strict';
const server = await createServer({ server: { host: '127.0.0.1', port: 0 } });
await server.listen();
const browser = await chromium.launch({ headless: true, ...(process.env.OFFICE_BROWSER ? { executablePath: process.env.OFFICE_BROWSER } : {}) });
try {
  const page = await browser.newPage();
  await page.route('**/__resources', async route => route.fulfill({ contentType: 'text/html', body: await server.transformIndexHtml('/__resources', '<script type="module">import * as THREE from "three"; window.THREE = THREE;</script>') }));
  await page.goto(`${server.resolvedUrls.local[0]}__resources`);
  await page.waitForFunction(() => !!window.THREE);
  const result = await page.evaluate(async () => {
    const T = window.THREE;
    const { Laptop } = await import('/features/workers/laptop.ts');
    const { Worker } = await import('/world/character/worker.ts');
    const { chair } = await import('/world/office/seats.ts');
    const renderer = new T.WebGLRenderer();
    renderer.setSize(320, 240);
    const scene = new T.Scene(), camera = new T.PerspectiveCamera(60, 4 / 3, .1, 100);
    camera.position.set(0, 2, 3); camera.lookAt(0, .5, 0);
    scene.add(new T.AmbientLight(0xffffff, 2));
    const retained = [];
    for (let i = 0; i < 4; i++) {
      const laptop = new Laptop(i % 2 ? 'tome' : 'laptop'); scene.add(laptop.root);
      laptop.update(1, undefined); renderer.render(scene, camera);
      scene.remove(laptop.root); laptop.dispose(); renderer.render(scene, camera);
      retained.push({ ...renderer.info.memory, programs: renderer.info.programs.length });
    }
    const workerRetained = [];
    for (let i = 0; i < 4; i++) {
      const worker = new Worker(`Worker ${i}`, '#4f86f7'); scene.add(worker.root);
      renderer.render(scene, camera); scene.remove(worker.root); worker.dispose(); renderer.render(scene, camera);
      workerRetained.push({ ...renderer.info.memory, programs: renderer.info.programs.length });
    }
    const seat = chair('#4f86f7'); scene.add(seat); renderer.render(scene, camera);
    const box = new T.Box3().setFromObject(seat);
    const chairCalls = renderer.info.render.calls;
    const triangleCount = renderer.info.render.triangles;
    seat.rotation.y = Math.PI / 2; renderer.render(scene, camera);
    const rotated = new T.Box3().setFromObject(seat);
    renderer.dispose();
    return { retained, workerRetained, chairCalls, triangleCount, box: { min: box.min.toArray(), max: box.max.toArray() }, rotated: { min: rotated.min.toArray(), max: rotated.max.toArray() } };
  });
  console.log(JSON.stringify(result));
  assert.ok(result.retained.every(r => r.geometries === 0), 'removed laptops must release all owned GPU geometry');
  assert.equal(result.retained[3].textures, result.retained[0].textures, 'canvas textures must not accumulate');
  assert.equal(result.retained[3].programs, result.retained[0].programs, 'owned screen materials must not accumulate');
  assert.ok(result.workerRetained.every(r => r.geometries <= 1), 'departed workers may retain only Three shared sprite geometry');
  assert.equal(result.workerRetained[3].programs, result.workerRetained[0].programs, 'unique worker materials must not accumulate');
  assert.ok(result.chairCalls <= 2, `one call per chair material, got ${result.chairCalls}`);
  assert.ok(result.triangleCount > 100, 'retain curved seat and back geometry');
  assert.ok(Math.abs(result.box.min[0] + result.rotated.max[2]) < .00001, 'chair rotation preserves merged coordinates');
} finally { await browser.close(); await server.close(); }
