// Local headless acceptance of the real office entry point, loader and Dog controller.
// The overview and first close-up keep live server state. The nine-action gallery uses
// explicit client-only pose samples on the floor; it does not claim server pet interaction.
import { chromium } from 'playwright-core';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const [base = 'http://127.0.0.1:4691', out, comparison] = process.argv.slice(2);
if (!out || !['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('Use a disposable local office and an evidence directory');
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.DOG_REVIEW_BROWSER ?? chromium.executablePath() });
const report = { errors: [], screenshots: [], poses: [], resources: [], failure: null, recovery: null };
// Overview hides asynchronously built ceilings every 20 world ticks. Wait for
// actual rendered frames, not only the loading overlay or the model promise.
async function overviewReady(page) {
  await page.bringToFront();
  await page.waitForFunction(() => window.__office.camera.position.y > 8);
  const frame = await page.evaluate(() => window.__office.renderer.info.render.frame);
  await page.waitForFunction((frame) => window.__office.renderer.info.render.frame >= frame + 80, frame, { timeout: 60000 });
}
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.on('pageerror', (e) => report.errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') report.errors.push(m.text()); });
  page.on('response', (r) => { if (/dog-corgi_long.*\.glb/.test(r.url())) report.resources.push({ url: r.url(), status: r.status() }); });
  const shot = async (file) => { await page.screenshot({ path: `${out}/${file}.png` }); report.screenshots.push(`${file}.png`); };
  const canvasShot = async (file, png) => { await writeFile(`${out}/${file}.png`, Buffer.from(png.split(',')[1], 'base64')); report.screenshots.push(`${file}.png`); };
  await page.goto(`${base}/?overview`);
  await page.waitForFunction(() => window.__office?.dog?.breed === 'corgi_long' && !document.querySelector('#loading'), null, { timeout: 30000 });
  assert.equal(await page.evaluate(() => window.__office.dog.ready), true);
  await overviewReady(page);
  await shot('办公室俯视全景');
  report.live = await page.evaluate(() => ({ state: window.__office.store.dog, breed: window.__office.dog.breed, connected: window.__office.net.up }));
  await page.evaluate(async () => {
    // Wait for the last scheduled live frame before taking manual camera views.
    await new Promise((resolve) => requestAnimationFrame(resolve));
    window.requestAnimationFrame = () => 0;
  });
  await page.waitForTimeout(150); // Drain the one callback already queued by the office.
  const livePng = await page.evaluate(() => {
    const o = window.__office, p = o.dog.root.position, s = o.dog.root.scale.y;
    o.camera.fov = 39; o.camera.zoom = 1;
    o.camera.position.set(p.x - 1.3 * s, .95 * s, p.z + 1.75 * s);
    o.camera.lookAt(p.x, .35 * s, p.z);
    o.camera.updateProjectionMatrix(); o.renderer.render(o.scene, o.camera);
    return o.renderer.domElement.toDataURL('image/png');
  });
  await canvasShot('办公室实时近景', livePng);
  for (const act of ['stand', 'walk', 'run', 'wag', 'sniff', 'sit', 'bark', 'lie', 'nap']) {
    const { png, ...sample } = await page.evaluate((act) => {
      const o = window.__office, dog = o.dog;
      const moving = act === 'walk' || act === 'run';
      const x = 16, z = 1.6; // A real server lounge spot, clear of furniture.
      const fixture = { name: '不理', coat: 7, breed: 'corgi_long', path: moving ? [[x, z], [x, z + 100]] : [[x, z]],
        speed: moving ? act === 'run' ? 2.4 : .8 : 0, act: moving ? 'stand' : act, face: -.45, elapsed: 0 };
      dog.setCostume(null);
      dog.sync(fixture, performance.now());
      for (let i = 0; i < 60; i++) dog.update(1 / 60);
      dog.root.traverse((o) => { if (o.isSprite) o.visible = false; }); // Labels obscure the coat from above.
      dog.root.updateMatrixWorld(true);
      const p = dog.root.position, s = dog.root.scale.y;
      o.camera.fov = 36; o.camera.zoom = 1;
      o.camera.position.set(p.x - 1.15 * s, .9 * s, p.z + 1.9 * s);
      o.camera.lookAt(p.x, .36 * s, p.z);
      o.camera.updateProjectionMatrix(); o.renderer.render(o.scene, o.camera);
      const mats = [];
      dog.root.traverse((m) => {
        if (m.isMesh && m.material.vertexColors) mats.push({ colorCount: m.geometry.getAttribute('color')?.count, shader: m.material.customProgramCacheKey() });
      });
      return { png: o.renderer.domElement.toDataURL('image/png'), act, fixture, gradientMaterials: mats, activeClips: [...dog.rig.clips].filter(([, c]) => c.w > 0).map(([name]) => name) };
    }, act);
    assert.equal(sample.gradientMaterials.length, 2);
    assert.ok(sample.activeClips.includes(act), `Dog controller plays ${act}`);
    report.poses.push(sample);
    await canvasShot(act === 'stand' ? '不理长毛近景' : `动作-${act}`, png);
    if (act === 'stand' || act === 'lie') {
      const sidePng = await page.evaluate(() => {
        const o = window.__office, dog = o.dog, p = dog.root.position, s = dog.root.scale.y;
        const offset = p.clone().set(-1.85 * s, .48 * s, 0).applyQuaternion(dog.root.quaternion);
        o.camera.position.copy(p).add(offset);
        o.camera.lookAt(p.x, .28 * s, p.z); o.camera.updateProjectionMatrix();
        o.renderer.render(o.scene, o.camera);
        return o.renderer.domElement.toDataURL('image/png');
      });
      await canvasShot(act === 'stand' ? '不理长毛侧面近景' : '不理长毛趴姿侧面近景', sidePng);
    }
  }
  const topPng = await page.evaluate(() => {
    const o = window.__office, p = o.dog.root.position, s = o.dog.root.scale.y;
    o.camera.position.set(p.x + .1, 3.5 * s, p.z + .1);
    o.camera.lookAt(p.x, 0, p.z); o.camera.updateProjectionMatrix();
    o.dog.root.traverse((m) => { if (m.isSprite) m.visible = false; });
    o.renderer.render(o.scene, o.camera);
    return o.renderer.domElement.toDataURL('image/png');
  });
  await canvasShot('不理长毛俯视近景', topPng);
  // Changing coat still updates the same shader uniforms; another breed stays on its old materials.
  report.palette = await page.evaluate(async () => {
    const o = window.__office, dog = o.dog, results = [];
    for (const [breed, coat] of [['corgi_long', 0], ['corgi', 7], ['corgi_long', 7]]) {
      dog.sync({ name: '不理', breed, coat, path: [[16, 1.6]], speed: 0, act: 'stand', face: 0, elapsed: 0 }, performance.now());
      const loaded = await dog.ready; dog.update(0); o.renderer.render(o.scene, o.camera);
      let gradients = 0;
      dog.root.traverse((m) => { if (m.isMesh && m.material.vertexColors) gradients++; });
      results.push({ breed, coat, loaded, gradients, colors: dog.coatMats.map((m) => m.color.getHexString()) });
    }
    return results;
  });
  assert.deepEqual(report.palette.map((p) => p.gradients), [2, 0, 2]);
  assert.ok(report.palette.every((p) => p.loaded));
  assert.notDeepEqual(report.palette[0].colors, report.palette[2].colors);
  const failed = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  await failed.route('**/dog-corgi_long-*.glb', (route) => route.abort('failed'));
  await failed.goto(`${base}/?overview`);
  await failed.waitForFunction(() => !!window.__office?.dog && !!window.__office.store.floor && !document.querySelector('#loading'), null, { timeout: 30000 });
  report.failure = await failed.evaluate(async () => ({ loaded: await window.__office.dog.ready, connected: window.__office.net.up, officeVisible: !!window.__office.scene && !!window.__office.store.floor }));
  assert.equal(report.failure.loaded, false);
  assert.equal(report.failure.officeVisible, true);
  assert.equal(report.failure.connected, true);
  await overviewReady(failed);
  await failed.screenshot({ path: `${out}/模型加载失败-办公室保留.png` });
  await failed.unroute('**/dog-corgi_long-*.glb');
  await failed.reload();
  await failed.waitForFunction(() => window.__office?.dog?.breed === 'corgi_long' && !document.querySelector('#loading'));
  report.recovery = await failed.evaluate(async () => ({ loaded: await window.__office.dog.ready, breed: window.__office.dog.breed }));
  assert.equal(report.recovery.loaded, true);
  await overviewReady(failed);
  await failed.screenshot({ path: `${out}/恢复加载-不理返回.png` });
  assert.deepEqual(report.errors, []);
  if (comparison) {
    await page.setViewportSize({ width: 1440, height: 960 });
    await page.goto(new URL(`file://${comparison}`).href);
    await page.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth));
    await page.screenshot({ path: `${out}/原版与长毛对比.png`, fullPage: true });
  }
} finally {
  await writeFile(`${out}/浏览器验证.json`, JSON.stringify(report, null, 2));
  await browser.close();
}
console.log(JSON.stringify(report, null, 2));
