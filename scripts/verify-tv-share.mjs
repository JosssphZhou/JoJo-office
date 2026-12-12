// Real E -> getDisplayMedia -> TV -> screenshot pixels. See docs/verify-tv-share.md.
// Chromium supplies a fake display; camera aiming uses the debug handle, walking uses W.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { ELEVATOR_FRONT, TV } from '../src/shared/layout.ts';
import { LOUNGE } from '../src/shared/lounge.ts';
import { doctorInstance, ROOT, startInstance, stopInstance } from './verify-office/instances.mjs';

const args = process.argv.slice(2);
const options = { out: undefined, scenario: 'all' };
while (args.length) {
  const flag = args.shift();
  const value = args.shift();
  if (flag === '--out' && value && !value.startsWith('--')) options.out = path.resolve(value);
  else if (flag === '--case' && ['all', 'success', 'cancel'].includes(value)) options.scenario = value;
  else throw new Error('用法：node --import tsx scripts/verify-tv-share.mjs [--out 新目录] [--case all|success|cancel]');
}
// A new evidence directory prevents an old passing result from surviving a failed run.
const out = options.out ?? path.join(os.tmpdir(), `verify-tv-share-${Date.now()}`);
assert.ok(!existsSync(out), `证据目录已经存在，请换一个新目录：${out}`);
mkdirSync(out, { recursive: true });
const report = {
  status: 'RUNNING', startedAt: new Date().toISOString(),
  command: ['node', '--import', 'tsx', 'scripts/verify-tv-share.mjs', ...process.argv.slice(2)],
  commit: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim(),
  data: '一次性 herdr 办公室的模拟员工；Chromium 虚拟显示源，不读取真实窗格或桌面',
  positioning: '位置只通过 W 改变；调试入口只调整镜头，不证明真实鼠标操作',
  sampling: '等待伸手动画结束，电视内框上方 75% 区域取样，排除下方手部',
  thresholds: { nonBlack: 0.1, changedFromIdle: 0.2, luminanceSpread: 12, changedBetweenFrames: 0.0005 },
  cases: [], cleanup: {},
};
const log = (line) => console.log(line);
let interrupted = false, activeBrowser;
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => {
  interrupted = true;
  // Closing this browser interrupts waits, so the normal finally blocks clean the instance too.
  void activeBrowser?.close().catch(() => {});
});
const facts = (page) => page.evaluate(() => {
  const o = window.__office;
  const map = o.office.tvScreen.material.map;
  const v = map?.isVideoTexture ? map.image : undefined;
  return {
    position: { x: o.player.pos.x, y: o.player.pos.y, z: o.player.pos.z },
    floor: o.store.floor, hint: document.querySelector('#hint')?.innerText,
    sharing: window.__voice.sharing, videoTexture: !!map?.isVideoTexture,
    video: v ? { width: v.videoWidth, height: v.videoHeight, readyState: v.readyState,
      time: v.currentTime, paused: v.paused, live: v.srcObject?.getVideoTracks()[0]?.readyState === 'live' } : null,
    captures: window.__captureEvidence,
  };
});
async function frames(page, count = 3) {
  const before = await page.evaluate(() => window.__office.renderer.info.render.frame);
  await page.waitForFunction(({ before, count }) => window.__office.renderer.info.render.frame > before + count,
    { before, count }, { timeout: 10000 });
}
async function aim(page, x, z, height = 1.4) {
  await page.evaluate(({ x, z, height }) => {
    const p = window.__office.player;
    p.camYaw = Math.atan2(p.pos.x - x, p.pos.z - z);
    p.lookPitch = Math.atan2(height - (p.pos.y + 1.4), Math.hypot(x - p.pos.x, z - p.pos.z));
  }, { x, z, height });
  await frames(page);
}
async function walk(page, x, z, record) {
  const start = await facts(page);
  await aim(page, x, z);
  // Crossing a plane avoids overshooting a tiny radius between renderer ticks.
  await page.keyboard.down('KeyW');
  try {
    await page.waitForFunction(({ x, z, sx, sz }) => {
      const p = window.__office.player.pos;
      const dx = x - sx, dz = z - sz;
      const distance = Math.hypot(dx, dz);
      return ((p.x - sx) * dx + (p.z - sz) * dz) / distance >= distance - 0.12;
    }, { x, z, sx: start.position.x, sz: start.position.z }, { timeout: 15000, polling: 'raf' });
  } finally { await page.keyboard.up('KeyW'); }
  const end = await facts(page);
  assert.ok(Math.hypot(end.position.x - x, end.position.z - z) < 0.7, '路线被阻挡或走过头');
  record.walk.push({ from: start.position, to: end.position, key: 'KeyW' });
}

// Project the actual TV mesh, inset its frame, and reject clipped/off-camera screens.
async function region(page) {
  return page.evaluate(() => {
    const o = window.__office, mesh = o.office.tvScreen;
    o.scene.updateMatrixWorld(true);
    o.camera.updateMatrixWorld();
    const { width, height } = mesh.geometry.parameters;
    const polygon = [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([x, y]) => {
      const v = mesh.position.clone().set(x * width * 0.45, y * height * 0.45, 0);
      mesh.localToWorld(v).project(o.camera);
      if (v.z < -1 || v.z > 1) throw new Error('电视在镜头外');
      return { x: (v.x + 1) * innerWidth / 2, y: (1 - v.y) * innerHeight / 2 };
    });
    if (polygon.some(p => p.x < 0 || p.y < 0 || p.x > innerWidth || p.y > innerHeight)) throw new Error('电视未完整入镜');
    const x = Math.floor(Math.min(...polygon.map(p => p.x)));
    const y = Math.floor(Math.min(...polygon.map(p => p.y)));
    const clip = { x, y, width: Math.ceil(Math.max(...polygon.map(p => p.x))) - x,
      height: Math.ceil(Math.max(...polygon.map(p => p.y))) - y };
    if (clip.width < 160 || clip.height < 90) throw new Error('电视区域过小，无法判断画面');
    return { clip, polygon, scale: devicePixelRatio };
  });
}
async function shot(page, name, area, record) {
  const full = path.join(out, `${name}.png`);
  const crop = path.join(out, `${name}-电视.png`);
  await page.screenshot({ path: full, timeout: 10000 });
  const png = await page.screenshot({ path: crop, clip: area.clip, timeout: 10000 });
  record.shots.push({ full, crop });
  // Decode the screenshot, never the video/canvas texture: evidence must be rendered pixels.
  return page.evaluate(async ({ base64, area }) => {
    const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width; canvas.height = bitmap.height;
    const g = canvas.getContext('2d', { willReadFrequently: true });
    g.drawImage(bitmap, 0, 0); bitmap.close();
    const pixels = g.getImageData(0, 0, canvas.width, canvas.height).data;
    const samples = [];
    // Bilinear points stay inside the projected TV quadrilateral, excluding the wall and bezel.
    for (let row = 0; row < 54; row++) for (let col = 0; col < 96; col++) {
      const u = (col + 0.5) / 96, v = 0.75 * (row + 0.5) / 54, p = area.polygon;
      const x = (1 - v) * ((1 - u) * p[0].x + u * p[1].x) + v * ((1 - u) * p[3].x + u * p[2].x);
      const y = (1 - v) * ((1 - u) * p[0].y + u * p[1].y) + v * ((1 - u) * p[3].y + u * p[2].y);
      const px = Math.min(canvas.width - 1, Math.max(0, Math.floor((x - area.clip.x) * canvas.width / area.clip.width)));
      const py = Math.min(canvas.height - 1, Math.max(0, Math.floor((y - area.clip.y) * canvas.height / area.clip.height)));
      const i = (py * canvas.width + px) * 4;
      samples.push([pixels[i], pixels[i + 1], pixels[i + 2]]);
    }
    return samples;
  }, { base64: png.toString('base64'), area });
}
const difference = (a, b) => a.filter((rgb, i) => rgb.reduce((sum, c, j) => sum + Math.abs(c - b[i][j]), 0) / 3 > 18).length / a.length;
function metrics(pixels, idle) {
  const light = pixels.map(([r, g, b]) => r * 0.2126 + g * 0.7152 + b * 0.0722);
  const mean = light.reduce((a, b) => a + b, 0) / light.length;
  return { nonBlack: pixels.filter(rgb => Math.max(...rgb) > 35).length / pixels.length,
    changedFromIdle: difference(pixels, idle),
    luminanceSpread: Math.sqrt(light.reduce((sum, l) => sum + (l - mean) ** 2, 0) / light.length) };
}

async function scenario(entry, kind) {
  const record = { kind, status: 'RUNNING', walk: [], shots: [], pageErrors: [] };
  report.cases.push(record);
  let browser, page;
  try {
    assert.ok(!interrupted, '验证被中断');
    const gpu = process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist']
      : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
    const libs = path.join(os.homedir(), '.local/share/verify-office-libs/root/usr/lib/x86_64-linux-gnu');
    browser = await chromium.launch({ headless: true, channel: 'chromium',
      env: process.platform === 'linux' && existsSync(libs)
        ? { ...process.env, LD_LIBRARY_PATH: [libs, process.env.LD_LIBRARY_PATH].filter(Boolean).join(':') } : undefined,
      args: [...gpu, '--force-device-scale-factor=2', '--window-size=1440,1000',
        '--autoplay-policy=no-user-gesture-required',
        ...(kind === 'success' ? ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream',
          '--auto-select-desktop-capture-source=Entire screen'] : ['--auto-reject-capture'])],
    });
    activeBrowser = browser;
    assert.ok(!interrupted, '验证被中断');
    record.browserVersion = browser.version();
    const context = await browser.newContext({ viewport: null, locale: 'zh-CN' });
    // Whiteboard requests otherwise lazily look up the real machine's Linear credentials.
    await context.route('**/linear/board?*', route => route.fulfill({ json: { sample: true } }));
    await context.addInitScript(() => {
      localStorage.setItem('agent-office.profile', JSON.stringify({ name: '电视验证', color: '#4f86f7', look: { skin: 2, hair: 1, style: 0 } }));
      localStorage.setItem('agent-office.settings', JSON.stringify({ muted: true, notify: false }));
      // Observe outcomes without replacing capture with a canvas stream or changing TV materials.
      window.__captureEvidence = [];
      if (!navigator.mediaDevices?.getDisplayMedia) return;
      const original = navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getDisplayMedia = async (...args) => {
        const call = { result: 'pending', userActivation: navigator.userActivation.isActive };
        window.__captureEvidence.push(call);
        try { const stream = await original(...args); call.result = 'stream'; return stream; }
        catch (err) { call.result = 'rejected'; call.errorName = err.name; throw err; }
      };
    });
    page = await context.newPage();
    page.setDefaultTimeout(20000);
    page.on('pageerror', err => record.pageErrors.push(err.message));
    await page.goto(entry.base);
    await page.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'), null, { timeout: 90000 });
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.__office.player.enabled);
    await page.keyboard.press('Tab');
    await page.getByRole('menuitem', { name: '设置', exact: true }).press('Enter');
    await page.getByRole('radio', { name: '第一人称', exact: true }).press('Enter');
    await page.locator('.settings .close').press('Enter');
    await page.waitForFunction(() => window.__office.player.enabled && window.__office.player.view === 'first');
    record.webgl = await page.evaluate(() => {
      const gl = window.__office.renderer.getContext();
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      return { renderer: gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER),
        viewport: [innerWidth, innerHeight], scale: devicePixelRatio };
    });
    await page.screenshot({ path: path.join(out, `${kind}-01-进门.png`) });
    record.shots.push({ full: path.join(out, `${kind}-01-进门.png`) });
    // Walk out of the elevator, then turn into the lounge.
    const start = await facts(page);
    const turnZ = ELEVATOR_FRONT + 1.4;
    await walk(page, start.position.x, turnZ, record);
    await walk(page, LOUNGE.couch.x + 1.15, turnZ, record);
    await walk(page, LOUNGE.couch.x + 1.15, TV.z, record);
    await aim(page, TV.x, TV.z, TV.y);
    await page.waitForFunction(() => {
      const h = document.querySelector('#hint');
      return h && !h.classList.contains('hidden') && /电视/.test(h.innerText) && /共享/.test(h.innerText);
    });
    const area = await region(page);
    assert.equal(area.scale, 2, '截图必须使用 2 倍像素比');
    record.region = area;
    const idle = await shot(page, `${kind}-02-待机`, area, record);
    record.before = await facts(page);
    assert.equal(record.before.videoTexture, false, '共享前应显示待机画面');
    await page.keyboard.press('KeyE');
    await page.waitForFunction(() => window.__captureEvidence.length === 1 && window.__captureEvidence[0].result !== 'pending');
    await page.waitForFunction(() => window.__office.hands.reachT < 0, null, { timeout: 5000 });
    if (kind === 'success') {
      await page.waitForFunction(() => {
        const map = window.__office.office.tvScreen.material.map, v = map?.image;
        return window.__voice.sharing && map?.isVideoTexture && v.videoWidth > 0 && v.readyState >= 2 && !v.paused;
      });
      await frames(page, 6);
      record.shared = await facts(page);
      assert.equal(record.shared.captures[0].result, 'stream');
      assert.equal(record.shared.captures[0].userActivation, true, 'E 键必须提供用户激活');
      assert.equal(record.shared.video.live, true);
      const first = await shot(page, 'success-03-共享画面', area, record);
      record.pixels = metrics(first, idle);
      const t = report.thresholds;
      assert.ok(record.pixels.nonBlack >= t.nonBlack, '电视区域仍接近黑屏');
      assert.ok(record.pixels.changedFromIdle >= t.changedFromIdle, '电视区域仍接近待机画面');
      assert.ok(record.pixels.luminanceSpread >= t.luminanceSpread, '电视区域没有可辨认的画面');
      let moving = false;
      record.motion = [];
      for (let i = 0; i < 3 && !moving; i++) {
        await page.waitForTimeout(1200);
        const later = await shot(page, `success-04-后续帧-${i + 1}`, area, record);
        const diff = difference(later, first);
        record.motion.push({ changedBetweenFrames: diff, pixels: metrics(later, idle), video: (await facts(page)).video });
        moving = diff >= t.changedBetweenFrames;
      }
      assert.ok(moving, '电视截图没有后续帧变化，可能卡在首帧');
      await page.keyboard.press('Tab');
      await page.getByRole('menuitem', { name: '停止共享', exact: true }).click();
      await page.waitForFunction(() => !window.__voice.sharing && !window.__office.office.tvScreen.material.map?.isVideoTexture);
      await page.keyboard.press('Escape');
      await frames(page, 6);
      const stopped = await shot(page, 'success-05-停止共享', area, record);
      record.stopped = { ...await facts(page), changedFromIdle: difference(stopped, idle) };
      assert.ok(record.stopped.changedFromIdle < 0.05, '停止后电视没有回到待机画面');
    } else {
      // Native Chromium refusal, not a replacement getDisplayMedia implementation.
      record.failureSource = 'Chromium --auto-reject-capture 自动拒绝，不是人工取消系统选择器';
      record.cancelled = await facts(page);
      assert.equal(record.cancelled.captures[0].result, 'rejected');
      assert.equal(record.cancelled.captures[0].errorName, 'NotAllowedError');
      assert.equal(record.cancelled.sharing, false);
      assert.equal(record.cancelled.videoTexture, false);
      await frames(page, 3);
      const cancelled = await shot(page, 'cancel-03-未共享提示', area, record);
      record.noticeDifference = difference(cancelled, idle);
      assert.ok(record.noticeDifference > 0.005, '取消后电视仍是原待机画面，没有反馈');
    }
    assert.deepEqual(record.pageErrors, [], '办公室页面发生异常');
    record.status = 'PASS';
  } catch (err) {
    record.status = 'FAIL'; record.error = err.message;
    if (page) {
      record.last = await facts(page).catch(() => null);
      const failure = path.join(out, `${kind}-失败.png`);
      await page.screenshot({ path: failure, timeout: 10000 }).then(() => record.shots.push({ full: failure })).catch(() => {});
    }
  } finally {
    await page?.keyboard.up('KeyW').catch(() => {});
    try { await browser?.close(); record.browserClosed = true; }
    catch (err) { record.status = 'FAIL'; record.cleanupError = err.message; }
    activeBrowser = undefined;
  }
  log(`${kind}: ${record.status}${record.error ? `（${record.error.split('\n')[0]}）` : ''}`);
}

let entry;
try {
  entry = await startInstance({ mode: 'herdr', workers: 0, projects: 1, features: {} });
  report.instance = { base: entry.base, port: entry.port, pid: entry.pid };
  const doctor = await doctorInstance(entry.port);
  report.doctor = doctor.checks;
  assert.ok(doctor.ok, '一次性办公室自检失败');
  for (const kind of options.scenario === 'all' ? ['success', 'cancel'] : [options.scenario]) await scenario(entry, kind);
  report.status = !interrupted && report.cases.every(c => c.status === 'PASS') ? 'PASS' : 'FAIL';
} catch (err) { report.status = 'FAIL'; report.error = err.message; }
finally {
  if (entry) {
    try {
      report.cleanup = await stopInstance(entry.port);
      if (!report.cleanup.processGone || !report.cleanup.portFree || !report.cleanup.homeRemoved) report.status = 'FAIL';
    } catch (err) { report.status = 'FAIL'; report.cleanup = { error: err.message }; }
  }
  report.finishedAt = new Date().toISOString();
  writeFileSync(path.join(out, '结果.json'), JSON.stringify(report, null, 2));
  log(`${report.status}，证据：${out}`);
  if (report.error) log(report.error.split('\n')[0]);
  process.exitCode = report.status === 'PASS' ? 0 : 1;
}
