// Real named herdr session -> office CLI -> overview -> employee click -> staff card.
// The calling fixture owns the session and port; no command here writes to a pane.
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright-core';

const [base, out, mode = 'on'] = process.argv.slice(2);
const url = new URL(base);
assert.equal(url.hostname, '127.0.0.1');
assert.notEqual(url.port, '4610');
assert.ok(out && ['on', 'off', 'ambiguous'].includes(mode));
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true, channel: 'chromium', args: ['--force-device-scale-factor=2', '--window-size=1440,1000'] });
try {
  // Native Chromium scale, no device emulation or context deviceScaleFactor.
  const context = await browser.newContext({ viewport: null });
  await context.addInitScript(() => {
    localStorage.setItem('agent-office.profile', JSON.stringify({ name: '命名验收', color: '#4f86f7', look: { skin: 2, hair: 1, style: 0 } }));
    localStorage.setItem('agent-office.language', 'zh-CN');
    localStorage.setItem('agent-office.settings', JSON.stringify({ muted: true, notify: false, view: 'third' }));
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(base + '/?overview');
  await page.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'), null, { timeout: 60_000 });
  await page.waitForTimeout(2000);
  await page.evaluate(() => window.__office.sky.show({ hour: 11, weather: 'clear' }));
  await page.waitForTimeout(1000);
  const state = await page.evaluate(() => ({
    dpr: devicePixelRatio, width: innerWidth, height: innerHeight,
    workers: [...window.__office.store.workers.values()].map(w => ({ id: w.id, name: w.name, topic: w.topic, mainPane: w.mainPane, deskId: w.deskId })),
    owl: window.__office.store.owl,
  }));
  assert.equal(state.dpr, 2);
  assert.equal(state.workers.length, mode === 'on' ? 1 : 2);
  assert.ok(state.workers.some(w => w.name === '测试命名工作区'));
  assert.equal(state.workers.filter(w => w.name === '主对话').length, mode === 'off' ? 1 : 0);
  assert.equal(!!state.owl, mode === 'on');
  if (mode === 'on') assert.equal(state.owl.worker.name, '主对话');
  if (mode === 'ambiguous') assert.ok(state.workers.some(w => w.name === '日志检查'));
  await page.screenshot({ path: `${out}/${mode}-俯视.png` });
  const worker = state.workers.find(w => w.name === '测试命名工作区');
  const point = await page.evaluate(id => {
    const o = window.__office;
    const root = o.workerViews.get(id).model.root;
    const v = root.getWorldPosition(root.position.clone());
    v.y += 0.7;
    v.project(o.camera);
    const r = document.querySelector('#scene').getBoundingClientRect();
    return { x: r.left + (v.x + 1) * r.width / 2, y: r.top + (1 - v.y) * r.height / 2 };
  }, worker.id);
  await page.mouse.click(point.x, point.y);
  await page.waitForSelector('.staff-backdrop');
  // The card names him on its title bar; it has no workspace or tab line any more.
  const where = await page.locator('.staff-card h2').innerText();
  assert.equal(await page.locator('.staff-where').count(), 0);
  assert.ok(!where.includes('未命名的主对话'));
  await page.screenshot({ path: `${out}/${mode}-员工卡片.png` });
  if (mode === 'on') {
    await page.keyboard.press('Escape');
    await page.waitForSelector('.staff-backdrop', { state: 'detached' });
    // A wider overview includes the existing loft, outside the default lobby crop.
    // Only the evidence camera moves; workers, seats and the owl stay as received.
    await page.evaluate(() => {
      const o = window.__office;
      o.scene.userData.namingRenderHook = o.scene.onBeforeRender;
      o.scene.onBeforeRender = (_r, _s, camera) => {
        camera.position.set(0, 38, 31);
        camera.lookAt(0, 1, 2);
        camera.updateMatrixWorld();
      };
    });
    await page.waitForTimeout(500);
    const owlVisible = await page.evaluate(() => {
      const root = window.__owl.model.root;
      const v = root.getWorldPosition(root.position.clone()).project(window.__office.camera);
      return root.visible && Math.abs(v.x) < 1 && Math.abs(v.y) < 1 && v.z < 1;
    });
    assert.equal(owlVisible, true, 'the one real owl is in the panorama');
    await page.screenshot({ path: `${out}/on-全景俯视.png` });
    await page.evaluate(() => {
      const scene = window.__office.scene;
      scene.onBeforeRender = scene.userData.namingRenderHook;
      delete scene.userData.namingRenderHook;
    });

    // Failure path through the real fixture's tab command: with two unnamed panes
    // and no main tab or dispatch registration, the owl vanishes and both sit down.
    // Fixture IDs were saved from creation responses, never from the focused pane.
    const fixture = JSON.parse(await readFile(`${out}/herdr-fixture.json`, 'utf8'));
    assert.match(fixture.session, /^pane-name-test-/);
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('HERDR_')));
    const tab = JSON.parse(execFileSync('herdr', ['--session', fixture.session, 'tab', 'get', fixture.mainTab], { env, encoding: 'utf8' }));
    assert.equal(tab.result.tab.label, '主对话');
    const command = ['--session', fixture.session, 'tab', 'rename', fixture.mainTab, '日志检查'];
    execFileSync('herdr', command, { env });
    await page.waitForFunction(() => !window.__office.store.owl && window.__office.store.workers.size === 2
      && [...window.__office.store.workers.values()].every(w => !w.mainPane && w.name !== '主对话'), null, { timeout: 30_000 });
    await page.waitForTimeout(800);
    const ambiguous = await page.evaluate(() => ({ dpr: devicePixelRatio, owl: window.__office.store.owl,
      workers: [...window.__office.store.workers.values()].map(w => ({ name: w.name, mainPane: w.mainPane, deskId: w.deskId })) }));
    assert.deepEqual(ambiguous.workers.map(w => w.name).sort(), ['日志检查', '测试命名工作区']);
    await page.screenshot({ path: `${out}/ambiguous-俯视.png` });
    await writeFile(`${out}/ambiguous-页面证据.json`, JSON.stringify({ command: ['herdr', ...command], ...ambiguous }, null, 2));
    console.log(JSON.stringify({ mode: 'ambiguous', ...ambiguous }));
  }
  await writeFile(`${out}/${mode}-页面证据.json`, JSON.stringify({ ...state, where, errors }, null, 2));
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ mode, state, where, errors }));
} finally {
  await browser.close();
}
