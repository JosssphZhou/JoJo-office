// Local acceptance only. Uses the real office, its Cat class, GLB loader and animations.
// CAT_REVIEW_BROWSER points to an already installed headless Chromium binary.
// Close-up poses are explicit client-only fixtures; the overview uses live server state.
import { chromium } from 'playwright-core';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const [base = 'http://127.0.0.1:4690', out] = process.argv.slice(2);
if (!out) throw new Error('usage: node blender/scripts/review_cat.mjs <base> <evidence-directory>');
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CAT_REVIEW_BROWSER, headless: true });
const report = { errors: [], screenshots: [], poses: [], failure: null };
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.on('pageerror', (e) => report.errors.push(e.message));
  await page.goto(`${base}/?overview`);
  await page.waitForFunction(() => window.__office?.cat?.root.visible, null, { timeout: 30000 });
  await page.evaluate(() => window.__office.cat.ready);
  await page.screenshot({ path: `${out}/办公室俯视全景.png` });
  report.screenshots.push('办公室俯视全景.png');
  report.live = await page.evaluate(() => window.__office.store.cat);
  // Let the last already scheduled frame finish, then pose and render explicitly.
  await page.evaluate(() => { window.requestAnimationFrame = () => 0; });
  await page.waitForTimeout(150);
  for (const act of ['sit', 'sleep', 'groom', 'stretch', 'purr', 'sniff', 'walk', 'jump']) {
    const state = await page.evaluate((act) => {
      const o = window.__office;
      const cat = o.cat;
      const desk = [...o.office.desks.values()].find((d) => !d.def.station && !d.def.beanbag && !d.def.room).def;
      const x = desk.x + Math.cos(desk.rotY) * .8 + Math.sin(desk.rotY) * .3;
      const z = desk.z - Math.sin(desk.rotY) * .8 + Math.cos(desk.rotY) * .3;
      const y = .78;
      const moving = act === 'walk' || act === 'jump';
      const fixture = { name: '卡皮', path: moving ? [[x, z - .6], [x, z]] : [[x, z]], speed: moving ? .8 : 0,
        act: moving ? 'sniff' : act, face: -.55, fromY: act === 'jump' ? 0 : y, toY: y, elapsed: 0 };
      cat.sync(fixture, performance.now() - (moving ? 300 : 0));
      for (let i = 0; i < 60; i++) cat.update(1 / 60);
      cat.root.updateMatrixWorld(true);
      const p = cat.root.position;
      cat.root.traverse((o) => { if (o.isSprite) o.visible = false; });
      o.camera.fov = 39;
      o.camera.zoom = 1;
      o.camera.position.set(p.x - 1.25, p.y + 1.02, p.z + 1.65);
      o.camera.lookAt(p.x, p.y + .34, p.z - .02);
      o.camera.updateProjectionMatrix();
      o.renderer.render(o.scene, o.camera);
      const rig = cat.rig;
      const coat = [];
      cat.root.traverse((m) => { if (m.isMesh && m.geometry.getAttribute('color')) coat.push({ vertices: m.geometry.getAttribute('color').count, vertexColors: m.material.vertexColors }); });
      return { act, fixture, coat, activeClips: [...rig.clips].filter(([, c]) => c.w > 0).map(([name]) => name) };
    }, act);
    assert.ok(state.coat.some((m) => m.vertexColors), 'the office keeps the exported gradient');
    assert.ok(state.activeClips.includes(act), `the actual Cat controller plays ${act}`);
    report.poses.push(state);
    const file = act === 'sit' ? '卡皮坐姿近景.png' : act === 'sleep' ? '卡皮桌上睡觉近景.png' : `动作-${act}.png`;
    await page.screenshot({ path: `${out}/${file}` });
    report.screenshots.push(file);
  }
  // A separate page fails the real cat model request: the office must keep working.
  const failed = await browser.newPage({ viewport: { width: 1000, height: 700 } });
  await failed.route('**/cat-maine-*.glb', (route) => route.abort('failed'));
  await failed.goto(`${base}/?overview`);
  await failed.waitForFunction(() => !!window.__office?.cat && !!window.__office.store.floor, null, { timeout: 30000 });
  report.failure = await failed.evaluate(async () => ({ catLoaded: await window.__office.cat.ready, officeAlive: !!window.__office.scene && !!window.__office.store.floor }));
  assert.equal(report.failure.catLoaded, false, 'a missing model reports failure');
  assert.equal(report.failure.officeAlive, true, 'a failed cat model leaves the office usable');
  await failed.screenshot({ path: `${out}/模型加载失败-办公室保留.png` });
  assert.deepEqual(report.errors, []);
} finally {
  await writeFile(`${out}/浏览器验证.json`, JSON.stringify(report, null, 2));
  await browser.close();
}
console.log(JSON.stringify(report, null, 2));
