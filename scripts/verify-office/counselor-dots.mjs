// Run after recording: node --import tsx scripts/verify-office/counselor-dots.mjs --out <new evidence folder>
// Uses the real dialog and HTTP path, with counselor.ts's disposable, delayed reply. Never drives a live office.
import { mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEBUG_NOTE, enter, openClient, runStep, watchErrors } from './drive.mjs';
import { doctorInstance, listener, startInstance, stopInstance } from './instances.mjs';
import { COUNSELOR_PATH } from '../../src/shared/counselor.ts';

const GREETING = '你好，我在。想聊些什么？';
const MESSAGE = '今天有点累，想和你聊一聊。';
const REPLY = '我在，慢慢说。';

function options(argv) {
  let out = path.join(os.tmpdir(), 'verify-office-evidence', `counselor-dots-${Date.now()}`);
  let freeze = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--freeze-dots') freeze = true;
    else if (argv[i] === '--out' && argv[i + 1] && !argv[i + 1].startsWith('--')) out = path.resolve(argv[++i]);
    else throw new Error('用法：node --import tsx scripts/verify-office/counselor-dots.mjs [--out 新目录] [--freeze-dots]');
  }
  return { out, freeze };
}

// Read rendered transforms over multiple frames, rather than trusting a CSS animation name.
async function motion(page) {
  return page.evaluate(async () => {
    const samples = [];
    const start = performance.now();
    while (performance.now() - start < 550) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const dots = document.querySelector('.counselor-dots');
      const line = document.querySelector('.counselor-line');
      const visible = (el) => !!el && !el.hidden && el.getClientRects().length > 0 && getComputedStyle(el).visibility === 'visible' && Number(getComputedStyle(el).opacity) > 0;
      samples.push({
        ms: performance.now() - start,
        visible: visible(dots),
        lineVisible: visible(line),
        dots: [...(dots?.children ?? [])].map((dot) => {
          const style = getComputedStyle(dot);
          return { visible: visible(dot), y: new DOMMatrixReadOnly(style.transform).m42, opacity: Number(style.opacity) };
        }),
      });
      if (!visible(dots)) break;
    }
    return samples;
  });
}

async function main() {
  const { out, freeze } = options(process.argv.slice(2));
  // Refuse an existing evidence directory, so a rerun cannot overwrite an earlier result.
  mkdirSync(path.dirname(out), { recursive: true });
  mkdirSync(out);
  const started = performance.now();
  const errors = [];
  const manifest = {
    startedAt: new Date().toISOString(), command: [process.execPath, '--import', 'tsx', ...process.argv.slice(1)],
    out, result: 'FAIL', data: '模拟 herdr 和咨询师会话；counselor.ts 延迟 1.5 秒回复，不调用真实 agent',
    positioning: DEBUG_NOTE, reducedMotion: 'no-preference',
    injection: freeze ? '只在验证页面注入 animation: none，用于证明静止的点会被拒绝' : null,
    steps: [], checks: [], errors, log: [],
  };
  const log = (line) => { manifest.log.push(line); console.log(line); };
  const check = (name, ok) => {
    manifest.checks.push({ name, ok: !!ok });
    if (!ok) throw new Error(name);
    log(`通过：${name}`);
  };
  let entry, client, page;
  let phase = '启动';
  let posts = 0;
  const shot = async (name) => {
    const file = path.join(out, `${name}.png`);
    await page.screenshot({ path: file, animations: 'allow', timeout: 10_000 });
    manifest.steps.push({ phase, shot: file });
    return file;
  };
  try {
    entry = await startInstance({ mode: 'herdr', workers: 0, features: { counselor: true, counselorName: 'Teacher Lu', king: '国王' } });
    manifest.instance = { base: entry.base, pid: entry.pid, features: entry.features };
    const doctor = await doctorInstance(entry.port);
    manifest.doctor = doctor.checks;
    check('只驱动自己启动且自检通过的一次性办公室', doctor.ok);
    client = await openClient({ client: 'chromium', base: entry.base, mode: entry.mode, size: [1440, 900], log });
    page = client.page;
    page.setDefaultTimeout(10_000);
    watchErrors(page, errors);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    page.on('request', (request) => {
      if (request.method() === 'POST' && new URL(request.url()).pathname === COUNSELOR_PATH.say) posts++;
    });
    await enter(page, entry.mode, log);
    manifest.webgl = await page.evaluate(() => {
      const gl = window.__office.renderer.getContext();
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      return { renderer: gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER), viewport: [innerWidth, innerHeight], devicePixelRatio };
    });
    check('截图页面的实际像素比为 2', manifest.webgl.devicePixelRatio === 2);
    phase = '走到咨询师座位前';
    manifest.steps.push(await runStep(page, { at: '咨询师', press: [], click: [], wait: 0, shot: '01-咨询师入口' }, out, 1, log));
    phase = '按 E 打开对话';
    await page.keyboard.press('KeyE');
    await page.locator('.counselor-dialog').waitFor();
    await page.waitForFunction((text) => document.querySelector('.counselor-line')?.textContent === text, GREETING);
    check('按 E 打开的对话属于 Teacher Lu', (await page.locator('.counselor-name').innerText()) === 'Teacher Lu');
    const input = page.locator('.counselor-input');
    const dots = page.locator('.counselor-dots');
    check('发送前没有思考省略号', !(await dots.isVisible()));
    await shot('02-开场白');

    phase = '空白输入的失败路径';
    await input.fill('   ');
    await input.press('Enter');
    await page.waitForTimeout(350);
    check('空白输入不发送请求且不显示思考省略号', posts === 0 && !(await dots.isVisible()));
    check('空白输入保留原来的开场白', (await page.locator('.counselor-line').innerText()) === GREETING);
    await shot('03-空白输入未发送');

    if (freeze) await page.addStyleTag({ content: '.counselor-dots i { animation: none !important; }' });
    phase = '发送一句话并等待回复';
    await input.fill(MESSAGE);
    const sent = page.waitForResponse((r) => new URL(r.url()).pathname === COUNSELOR_PATH.say && r.request().method() === 'POST');
    const [response] = await Promise.all([sent, input.press('Enter')]);
    const body = await response.json();
    manifest.send = { status: response.status(), ok: body.ok, posts };
    check('真实发送入口接受且只发送一次消息', response.ok() && body.ok === true && posts === 1);
    await dots.waitFor({ state: 'visible' });
    // Keep frame sampling running while screenshots are written; the fixture's reply still takes 1.5 s.
    const [samples] = await Promise.all([
      motion(page).then((samples) => { manifest.motion = samples; return samples; }),
      (async () => {
        for (const name of ['04-思考点第一帧', '05-思考点第二帧']) {
          check(`${name}截图前回复尚未出现`, await dots.isVisible() && !(await page.locator('.counselor-line').isVisible()));
          await shot(name);
          check(`${name}截图后仍在等待回复`, await dots.isVisible() && !(await page.locator('.counselor-line').isVisible()));
          if (name.startsWith('04')) await page.waitForTimeout(150);
        }
      })(),
    ]);
    manifest.motion = samples;
    check('回复前连续多帧可见三个点且回复文字隐藏', samples.length >= 3 && samples.at(-1).ms >= 500 && samples.every((s) => s.visible && !s.lineVisible && s.dots.length === 3 && s.dots.every((d) => d.visible)));
    const ranges = [0, 1, 2].map((i) => {
      const ys = samples.map((s) => s.dots[i].y);
      return Math.max(...ys) - Math.min(...ys);
    });
    manifest.motionRangePx = ranges;
    check('三个点分别发生了可测量的上下移动', ranges.every((range) => range > 0.5));
    check('等待时对话框显示刚发送的话', (await page.locator('.counselor-asked').innerText()).includes(MESSAGE));
    phase = '回复出来后省略号消失';
    await page.waitForFunction((text) => {
      const line = document.querySelector('.counselor-line');
      const dots = document.querySelector('.counselor-dots');
      return line?.textContent === text && !line.hidden && dots?.hidden === true;
    }, REPLY);
    check('固定回复完整可见且三个点消失', (await page.locator('.counselor-line').innerText()) === REPLY && await page.locator('.counselor-line').isVisible() && !(await dots.isVisible()));
    await shot('06-回复完成');
    check('用户路径中没有页面错误', errors.length === 0);
    manifest.result = 'PASS';
  } catch (error) {
    manifest.failed = { phase, message: error.message };
    log(`失败：${phase}：${error.message}`);
    if (page) await shot('失败时画面').catch((e) => { manifest.screenshotError = e.message; });
  } finally {
    if (client) {
      try { await client.close(); manifest.browserClosed = true; }
      catch { manifest.browserClosed = false; manifest.result = 'FAIL'; }
    }
    if (entry) {
      try {
        manifest.cleanup = { ...await stopInstance(entry.port), listenerAfter: listener(entry.port) ?? null };
        if (!manifest.cleanup.processGone || !manifest.cleanup.portFree || !manifest.cleanup.homeRemoved || manifest.cleanup.listenerAfter !== null) manifest.result = 'FAIL';
      } catch (e) { manifest.cleanup = { error: e.message }; manifest.result = 'FAIL'; }
    }
    if (errors.length) manifest.result = 'FAIL';
    manifest.finishedAt = new Date().toISOString();
    manifest.elapsedSeconds = (performance.now() - started) / 1000;
    log(`${manifest.result}；证据：${out}`);
    writeFileSync(path.join(out, '清单.json'), JSON.stringify(manifest, null, 2));
    process.exitCode = manifest.result === 'PASS' ? 0 : 1;
  }
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
