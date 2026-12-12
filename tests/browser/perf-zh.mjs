// Run against a disposable local office after npm run build. Never runs a worker or writes GitHub.
// OFFICE_TEST_PASSWORD=... OFFICE_BROWSER=... node tests/browser/perf-zh.mjs http://127.0.0.1:4621 /tmp/office-evidence
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
const [base, output] = process.argv.slice(2);
if (!base || !output || !process.env.OFFICE_TEST_PASSWORD || !['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('Provide a disposable loopback office, output directory and OFFICE_TEST_PASSWORD');
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true, ...(process.env.OFFICE_BROWSER ? { executablePath: process.env.OFFICE_BROWSER } : {}) });
const errors = [], results = [];
let page;
try {
  const context = await browser.newContext({ locale: 'zh-CN', viewport: { width: 760, height: 895 }, deviceScaleFactor: 3 });
  page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  const shot = async (name) => { await page.screenshot({ path: `${output}/${name}.png`, animations: 'disabled' }); };
  await page.goto(`${base}/login?tb=1`);
  await page.locator('#password').fill('deliberately-wrong-test-password');
  await page.locator('#submit').click();
  await page.waitForFunction(() => document.getElementById('error')?.textContent === '密码错误');
  await shot('01-login-error');
  await page.locator('#password').fill(process.env.OFFICE_TEST_PASSWORD);
  await page.locator('#submit').click();
  await page.waitForFunction(() => !!window.__office);
  await page.waitForFunction(() => !document.querySelector('#loading'));
  await page.getByRole('textbox', { name: '你的名字', exact: true }).fill('性能验证');
  await shot('02-character');
  await page.getByRole('button', { name: '进入办公室 🚪', exact: true }).click();
  await page.waitForFunction(() => window.__office?.net.up);
  await page.locator('.elevator .close').waitFor();
  await page.locator('.elevator .close').click();
  // Keep the mode explicit even when a server login redirect doesn't preserve its query string.
  if (!new URL(page.url()).searchParams.has('tb')) { await page.goto(`${base}/?tb=1`); await page.waitForFunction(() => window.__office?.net.up); await page.keyboard.press('Escape'); }
  await page.waitForFunction(() => !document.querySelector('#loading'));
  const handsPreserveScene = await page.evaluate(() => new Promise((resolve) => {
    const { renderer, hands } = window.__office, original = renderer.render;
    renderer.render = function (scene, camera) {
      const preserved = !this.autoClear;
      const value = original.call(this, scene, camera);
      if (scene === hands.scene) { this.render = original; resolve(preserved); }
      return value;
    };
  }));
  assert.equal(handsPreserveScene, true, 'hands must not erase the room when outlines are off');
  results.push({ check: 'hands-preserve-scene', passed: true });
  await shot('03-office');
  await page.keyboard.press('Tab');
  await page.locator('.menu-item').first().waitFor();
  await shot('04-menu');
  await page.locator('.menu-item').filter({ hasText: '设置' }).click();
  await shot('05-settings-personal');
  for (const label of ['声音与语音', '通知', '办公楼', '成员']) {
    await page.locator('.settings-tab').filter({ hasText: label }).click();
    await shot(`06-settings-${label}`);
  }
  await page.locator('.settings-tab').filter({ hasText: '个人' }).click();
  assert.equal(await page.getByRole('switch', { name: '终端浏览器模式' }).getAttribute('aria-checked'), 'true');
  await page.locator('.settings .close').click();
  await page.waitForFunction(() => !document.querySelector('#modal-root .backdrop, #modal-root .ui-backdrop'));
  await page.waitForFunction(() => !!document.pointerLockElement);
  results.push({ check: 'close-by-x', pointerLocked: true });
  await page.keyboard.press('KeyH');
  await page.locator('#modal-root .backdrop').waitFor();
  await shot('07-controls');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !!document.pointerLockElement && !document.querySelector('#modal-root .backdrop'));
  results.push({ check: 'close-by-escape', pointerLocked: true });
  const session = await page.context().newCDPSession(page);
  await session.send('Performance.enable');
  for (const mode of ['idle', 'active']) {
    if (mode === 'idle') await page.waitForTimeout(2300);
    else { await page.keyboard.down('KeyW'); await page.waitForFunction(() => window.__office.player.moving); }
    const before = await session.send('Performance.getMetrics');
    const stats = await page.evaluate(async () => {
      const o = window.__office, r = o.renderer, original = window.requestAnimationFrame;
      let frames = 0, cpu = 0; const times = [], starts = [];
      window.requestAnimationFrame = (cb) => original.call(window, (ts) => {
        const f = r.info.render.frame, start = performance.now(); cb(ts);
        if (r.info.render.frame !== f) { frames++; cpu += performance.now() - start; times.push(performance.now() - start); starts.push(start); }
      });
      const start = performance.now(); await new Promise((done) => setTimeout(done, 10000));
      window.requestAnimationFrame = original;
      const ms = performance.now() - start; times.sort((a, b) => a - b);
      return { ms, frames, fps: frames * 1000 / ms, frameCpuMs: cpu / frames, frameCpuP95: times[Math.floor(times.length * .95)], canvas: [r.domElement.width, r.domElement.height], dpr: devicePixelRatio, visibility: document.visibilityState, focused: document.hasFocus() };
    });
    const after = await session.send('Performance.getMetrics');
    results.push({ mode, stats, before, after });
    // A cap is deterministic; achieved throughput also depends on other apps and browser scheduling.
    assert.ok(stats.frames > 0, 'the canvas must continue drawing');
    assert.ok(stats.fps <= 31, JSON.stringify(stats));
    assert.deepEqual(stats.canvas, [760, 895]);
    if (mode === 'active') await page.keyboard.up('KeyW');
  }
  // Playwright enables focus emulation by default; turn it off to observe actual tab focus.
  await session.send('Emulation.setFocusEmulationEnabled', { enabled: false });
  const other = await page.context().newPage();
  await other.goto('about:blank');
  await other.bringToFront();
  const background = await page.evaluate(async () => {
    const r = window.__office.renderer, start = r.info.render.frame;
    await new Promise((resolve) => setTimeout(resolve, 3000));
    return { hidden: document.hidden, focused: document.hasFocus(), renderCalls: r.info.render.frame - start };
  });
  assert.ok(!background.focused || background.hidden, 'the second tab must take focus');
  assert.ok(background.renderCalls <= (background.hidden ? 0 : 28), JSON.stringify(background));
  results.push({ check: 'background-tab', ...background });
  await other.close();
  await page.bringToFront();
  await session.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  // Exercise the real setting in both directions, including its reload.
  for (const enabled of [false, true]) {
    await page.keyboard.press('Tab');
  await page.locator('.menu-item').first().waitFor();
    await page.locator('.menu-item').filter({ hasText: '设置' }).click();
    await page.locator('.settings-tab').filter({ hasText: '个人' }).click();
    await page.getByRole('switch', { name: '终端浏览器模式' }).click();
    await page.waitForURL((u) => u.searchParams.get('tb') === (enabled ? '1' : '0'));
    await page.waitForFunction(() => window.__office?.net.up);
    await page.locator('.elevator .close').waitFor();
    await page.locator('.elevator .close').click();
    await page.waitForFunction((expected) => window.__office.renderer.getPixelRatio() === expected, enabled ? 1 : 2);
    results.push({ check: 'toggle-and-reload', enabled });
  }
  // Rebase integration: a real login must preserve both overview and terminal mode.
  await context.clearCookies();
  await page.goto(`${base}/login?next=%2F%3Foverview&tb=1`);
  await page.locator('#password').fill(process.env.OFFICE_TEST_PASSWORD);
  await page.locator('#submit').click();
  await page.waitForURL((u) => u.pathname === '/' && u.searchParams.has('overview') && u.searchParams.get('tb') === '1');
  await page.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'));
  await page.locator('.elevator .close').waitFor();
  await page.locator('.elevator .close').click();
  await page.reload();
  await page.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'));
  await page.locator('.elevator .close').waitFor();
  await page.locator('.elevator .close').click();
  assert.equal(await page.evaluate(() => document.documentElement.classList.contains('overview')), true);
  assert.equal(await page.evaluate(() => window.__office.renderer.getPixelRatio()), 1);
  const cameraAt = () => page.evaluate(() => window.__office.camera.position.toArray());
  const cameraBefore = await cameraAt();
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(1000);
  await page.keyboard.up('KeyW');
  assert.deepEqual(await cameraAt(), cameraBefore, 'overview camera stays fixed during movement input');
  await shot('08-overview');
  results.push({ check: 'overview-login-and-reload', url: page.url(), pixelRatio: 1 });
  // Custom overview caps must also apply in ordinary mode, where the policy allows 60 fps.
  await page.goto(`${base}/?overview&tb=0&fps=12`);
  await page.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'));
  await page.locator('.elevator .close').waitFor();
  await page.locator('.elevator .close').click();
  const overview = await page.evaluate(async () => {
    const r = window.__office.renderer, original = window.requestAnimationFrame;
    let frames = 0;
    window.requestAnimationFrame = (cb) => original.call(window, (ts) => {
      const before = r.info.render.frame;
      cb(ts);
      if (r.info.render.frame !== before) frames++;
    });
    const at = performance.now();
    const input = setInterval(() => window.dispatchEvent(new Event('pointermove')), 10);
    await new Promise((done) => setTimeout(done, 5000));
    clearInterval(input);
    window.requestAnimationFrame = original;
    return { frames, fps: frames * 1000 / (performance.now() - at) };
  });
  assert.ok(overview.frames > 0 && overview.fps <= 13, JSON.stringify(overview));
  results.push({ check: 'overview-custom-cap-with-input', ...overview });
  assert.deepEqual(errors, []);
  await writeFile(`${output}/e2e.json`, JSON.stringify({ base, results, errors }, null, 2));
  console.log(JSON.stringify({ results: results.map(({ before, after, ...r }) => r), errors }, null, 2));
} catch (error) {
  await page?.screenshot({ path: `${output}/failure.png` }).catch(() => {});
  await writeFile(`${output}/failure.json`, JSON.stringify({ error: String(error), errors, url: page?.url(), text: await page?.locator('body').innerText().catch(() => '') }, null, 2));
  throw error;
} finally { await browser.close(); }
