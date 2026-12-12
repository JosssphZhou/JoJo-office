// Talking with the floor's dog, end to end in a throwaway office: walk up to it, P opens the talk bar, three lines
// each answered in the bubble over its head, one it can't answer (it dozes off), then Esc. With --mode visitor it
// checks the opposite: no P in the hint, and P opens nothing.
//   node --import tsx scripts/verify-office/buli-chat.mjs --out <new folder> [--size 390x844] [--mode visitor] [--video]
//   [--asleep route]: the failing line is made to fail by cutting its request off in the browser.
//   [--asleep break:<file>]: by making <file> (a `claude` wrapper put on PATH for the office, see docs/dog-pack.md) start nothing.
//   Without either, the server answers the failing line however it does.
// Never drives a live office.
import { mkdirSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEBUG_NOTE, enter, openClient, watchErrors } from './drive.mjs';
import { doctorInstance, listener, startInstance, stopInstance } from './instances.mjs';

const CHAT_PATH = '/api/pets/buli/chat';
const LINES = ['不理，今天乖不乖', '想不想吃小饼干', '我要去开会了哦'];
const SLEEPY = '困不困，睡一会儿吧';

function options(argv) {
  const o = { out: path.join(os.tmpdir(), 'verify-office-evidence', `buli-chat-${Date.now()}`), size: [1440, 900], mode: 'herdr', video: false, asleep: 'server' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i], v = argv[i + 1];
    if (a === '--out' && v) o.out = path.resolve(argv[++i]);
    else if (a === '--size' && /^\d+x\d+$/.test(v ?? '')) o.size = argv[++i].split('x').map(Number);
    else if (a === '--mode' && (v === 'herdr' || v === 'visitor')) o.mode = argv[++i];
    else if (a === '--asleep' && /^(server|route|break:.+)$/.test(v ?? '')) o.asleep = argv[++i];
    else if (a === '--video') o.video = true;
    else throw new Error('用法：node --import tsx scripts/verify-office/buli-chat.mjs [--out 新目录] [--size 宽x高] [--mode herdr|visitor] [--asleep server|route|break:文件] [--video]');
  }
  return o;
}

/** The king 1.1 m from the dog (its reach is 1.5), facing it (the debug handle; see DEBUG_NOTE). */
const nextToDog = (page) => page.evaluate(() => {
  const o = window.__office, p = o.player, d = o.dog.root.position;
  // From the side of the room's middle, so the dog has the room behind it.
  const dx = -d.x, dz = -d.z, len = Math.hypot(dx, dz) || 1;
  const at = { x: d.x + (dx / len) * 1.1, z: d.z + (dz / len) * 1.1 };
  if (p.seat) p.stand();
  p.clearKeys();
  p.pos.set(at.x, 0, at.z);
  p.vy = 0;
  const yaw = Math.atan2(d.x - at.x, d.z - at.z);
  p.facing = yaw;
  p.camYaw = yaw - Math.PI;
  if (p.view === 'first') p.lookPitch = -0.35;
  p.updateCamera(true);
  return { dog: { x: +d.x.toFixed(2), z: +d.z.toFixed(2) }, king: { x: +at.x.toFixed(2), z: +at.z.toFixed(2) } };
});

const hintText = (page) => page.evaluate(() => { const h = document.querySelector('#hint'); return !h || h.classList.contains('hidden') ? '' : h.innerText.replace(/\s*\n\s*/g, ' '); });

async function main() {
  const o = options(process.argv.slice(2));
  // Refuse an existing evidence directory, so a rerun cannot overwrite an earlier result.
  mkdirSync(path.dirname(o.out), { recursive: true });
  mkdirSync(o.out);
  const errors = [];
  const manifest = { startedAt: new Date().toISOString(), command: [process.execPath, '--import', 'tsx', ...process.argv.slice(1)], out: o.out, size: o.size, mode: o.mode, result: 'FAIL', positioning: DEBUG_NOTE, steps: [], checks: [], answers: [], errors, log: [] };
  const log = (line) => { manifest.log.push(line); console.log(line); };
  const check = (name, ok) => {
    manifest.checks.push({ name, ok: !!ok });
    if (!ok) throw new Error(name);
    log(`通过：${name}`);
  };
  let entry, client, page, phase = '启动', n = 0;
  const shot = async (name) => {
    const file = path.join(o.out, `${String(++n).padStart(2, '0')}-${name}.png`);
    await page.screenshot({ path: file, animations: 'allow', timeout: 10_000 });
    const where = await page.evaluate(() => {
      const o = window.__office, r = (v) => [+v.x.toFixed(2), +v.y.toFixed(2), +v.z.toFixed(2)];
      return { king: r(o.player.pos), dog: r(o.dog.root.position), camera: r(o.camera.position), dogDoing: o.store.dog?.act, pose: o.dog.pose };
    }).catch(() => null);
    manifest.steps.push({ phase, shot: file, where });
  };
  try {
    entry = await startInstance({ mode: o.mode, workers: 2, features: {} });
    manifest.instance = { base: entry.base, port: entry.port, pid: entry.pid };
    check('只驱动自己启动且自检通过的一次性办公室', (await doctorInstance(entry.port)).ok);
    const contextOptions = o.video ? { recordVideo: { dir: o.out, size: { width: o.size[0], height: o.size[1] } } } : {};
    client = await openClient({ client: 'chromium', base: entry.base, mode: entry.mode, size: o.size, log, contextOptions });
    page = client.page;
    page.setDefaultTimeout(15_000);
    watchErrors(page, errors);
    // Which address a "Failed to load resource" was.
    manifest.failedRequests = [];
    page.on('response', (r) => { if (r.status() >= 400) manifest.failedRequests.push(`${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}`); });
    await enter(page, entry.mode, log);
    check('截图页面的实际像素比为 2', (await page.evaluate(() => devicePixelRatio)) === 2);

    phase = '走到不理旁边';
    await page.waitForFunction(() => window.__office.dog.root.visible);
    // It walks about on its own: up to it again until it's in reach and the hint bar names it.
    for (let i = 0; i < 8 && !/不理|Buli/.test(manifest.hint ?? ''); i++) {
      manifest.placed = await nextToDog(page);
      log(`站到不理旁边 ${JSON.stringify(manifest.placed)}（${DEBUG_NOTE}）`);
      await page.waitForTimeout(1200);
      manifest.hint = await hintText(page);
      manifest.dogState = await page.evaluate(() => { const d = window.__office.store.dog; return d && { name: d.name, act: d.act, following: d.following }; });
    }
    log(`提示栏：${manifest.hint}`);

    if (o.mode === 'visitor') {
      check('访客的提示栏有抚摸，没有说话', /抚摸/.test(manifest.hint) && !/说话/.test(manifest.hint));
      await shot('访客提示栏');
      phase = '访客按 P';
      await page.keyboard.press('KeyP');
      await page.waitForTimeout(800);
      check('访客按 P 不打开对话', (await page.locator('.buli-bar').count()) === 0);
      await shot('访客按P之后');
    } else {
      check('提示栏写着 P 说话', /说话/.test(manifest.hint) && /抚摸/.test(manifest.hint));
      await shot('提示栏');
      phase = '按 P 打开对话';
      await page.keyboard.press('KeyP');
      await page.locator('.buli-bar').waitFor();
      await page.waitForFunction(() => document.activeElement?.classList.contains('buli-input'));
      check('输入框拿到焦点，P 没有打进去', (await page.locator('.buli-input').inputValue()) === '');
      check('右上角有关闭按钮', await page.locator('.buli-bar .buli-close').isVisible());
      // The office's own keys typed into the line do nothing in the office.
      const before = await page.evaluate(() => [window.__office.player.pos.x, window.__office.player.pos.z]);
      await page.locator('.buli-input').pressSequentially('wasd ep tgx', { delay: 60 });
      await page.waitForTimeout(400);
      const moved = await page.evaluate((b) => Math.hypot(window.__office.player.pos.x - b[0], window.__office.player.pos.z - b[1]), before);
      check('在输入框里打 W A S D E P T G X 只进了输入框，人没动，没开别的窗口', moved < 0.01 && (await page.locator('.buli-input').inputValue()) === 'wasd ep tgx' && (await page.locator('.backdrop, .ui-backdrop').count()) === 1);
      await page.locator('.buli-input').fill('');
      await page.waitForTimeout(700);
      await shot('对话打开');

      for (const [i, text] of LINES.entries()) {
        phase = `第 ${i + 1} 句`;
        const input = page.locator('.buli-input');
        await input.pressSequentially(text, { delay: 40 });
        const answered = page.waitForResponse((r) => new URL(r.url()).pathname === CHAT_PATH, { timeout: 30_000 });
        await input.press('Enter');
        await page.locator('.buli-bubble[data-look=thinking]').waitFor();
        if (i === 0) {
          check('等回复时气泡里是三个点，不理坐着听', await page.locator('.buli-dots').isVisible() && (await page.evaluate(() => window.__office.dog.pose)) === 'sit');
          await shot('在想');
        }
        const res = await answered;
        const body = await res.json().catch(() => null);
        // Once its line has typed itself out in full.
        const reply = body?.reply ?? '';
        await page.waitForFunction((want) => document.querySelector('.buli-bubble .buli-line')?.textContent === want, reply);
        await page.waitForTimeout(500);
        const look = await page.locator('.buli-bubble').getAttribute('data-look');
        manifest.answers.push({ said: text, status: res.status(), server: body, bubble: await page.locator('.buli-line').innerText(), look });
        log(`${text} → ${look}：${reply}`);
        check(`第 ${i + 1} 句有回复，气泡显示它`, look === 'saying' && reply.length > 0);
        await shot(`回复${i + 1}`);
      }

      phase = '睡着';
      if (o.asleep === 'route') await page.route(`**${CHAT_PATH}`, (r) => r.abort('connectionreset'));
      if (o.asleep.startsWith('break:')) writeFileSync(o.asleep.slice(6), '#!/bin/sh\nexec /nonexistent-buli-verification-claude\n');
      await page.locator('.buli-input').pressSequentially(SLEEPY, { delay: 40 });
      await page.locator('.buli-input').press('Enter');
      await page.waitForFunction(() => document.querySelector('.buli-bubble')?.dataset.look === 'asleep', null, { timeout: 30_000 });
      await page.waitForTimeout(1500);
      manifest.asleep = { how: o.asleep === 'route' ? '浏览器里掐断请求' : o.asleep.startsWith('break:') ? '模型程序启动不了，服务端回睡着' : '服务端的回答', bubble: await page.locator('.buli-line').innerText(), pose: await page.evaluate(() => window.__office.dog.pose) };
      check('睡着时气泡变灰显示台词，不理趴下睡，没有错误提示', manifest.asleep.pose === 'nap' && manifest.asleep.bubble.length > 0 && (await page.locator('.ui-toast, .toast').count()) === 0);
      await shot('睡着');
      if (o.asleep === 'route') await page.unroute(`**${CHAT_PATH}`);

      phase = 'Esc 关掉';
      await page.keyboard.press('Escape');
      await page.locator('.buli-bar').waitFor({ state: 'detached' });
      await page.waitForTimeout(500);
      const after = await page.evaluate(() => ({ enabled: window.__office.player.enabled, pose: window.__office.dog.pose, bubble: !!document.querySelector('.buli-bubble') }));
      manifest.afterEsc = after;
      check('Esc 关掉以后能直接走动，气泡收起，不理照常', after.enabled && after.pose === null && !after.bubble);
      await page.keyboard.down('KeyW');
      await page.waitForTimeout(400);
      await page.keyboard.up('KeyW');
      await shot('关掉以后');
    }
    // The visitor office answers the shared room's session check (features/room) with a 404 on every page, before this feature.
    const known = o.mode === 'visitor' && manifest.failedRequests.every((r) => r === '404 GET /api/room/session');
    const real = errors.filter((e) => !(known && /Failed to load resource: .*404/.test(e)));
    if (real.length !== errors.length) manifest.knownErrors = errors.filter((e) => !real.includes(e));
    errors.splice(0, errors.length, ...real);
    check('用户路径中没有页面错误', errors.length === 0);
    manifest.result = 'PASS';
  } catch (error) {
    manifest.failed = { phase, message: error.message };
    log(`失败：${phase}：${error.message}`);
    if (page) await shot('失败时画面').catch(() => {});
  } finally {
    if (client) await client.close().catch(() => {});
    if (o.video) {
      // Playwright names the recording itself; give it the run's name.
      const webm = readdirSync(o.out).filter((f) => f.endsWith('.webm'));
      for (const [i, f] of webm.entries()) renameSync(path.join(o.out, f), path.join(o.out, `录屏${webm.length > 1 ? i + 1 : ''}.webm`));
    }
    if (entry) {
      manifest.cleanup = { ...(await stopInstance(entry.port).catch((e) => ({ error: e.message }))), listenerAfter: listener(entry.port) ?? null };
    }
    if (errors.length) manifest.result = 'FAIL';
    manifest.finishedAt = new Date().toISOString();
    log(`${manifest.result}；证据：${o.out}`);
    writeFileSync(path.join(o.out, '清单.json'), JSON.stringify(manifest, null, 2));
    process.exitCode = manifest.result === 'PASS' ? 0 : 1;
  }
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
