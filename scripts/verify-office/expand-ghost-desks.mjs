// Real page, keyboard and native floor-plan server; disposable local repo and owner session.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { enter, openClient, runStep, watchErrors } from './drive.mjs';
import { doctorInstance, listener, startInstance, stopInstance } from './instances.mjs';
import { WING, WING_DESKS, wingMinZ } from '../../src/shared/layout.ts';

export async function verifyExpansion(args) {
  const index = args.indexOf('--out');
  assert.ok(index >= 0 && args[index + 1], '--out 新目录 is required');
  const out = path.resolve(args[index + 1]);
  mkdirSync(path.dirname(out), { recursive: true }); mkdirSync(out);
  const compareOnly = args.includes('--compare-only');
  const language = args.includes('--english') ? 'en' : 'zh-CN';
  const report = { result: 'FAIL', language, compareOnly, startedAt: new Date().toISOString(), errors: [], shots: [], checks: [], responses: [], samples: [],
    boundary: '隔离原生办公室，本地临时 Git 项目，无模型或真实员工；登录走一次性 /api/link，起点与镜头调试定位，走近和离开用 W/S，扩建用真实 E；声音调用有记录但未验证听感' };
  let entry, client, page;
  const check = (name, ok) => { report.checks.push({ name, ok }); assert.ok(ok, name); console.log(`通过：${name}`); };
  const shot = async name => { const file = path.join(out, name + '.png'); await page.screenshot({ path: file, timeout: 10000 }); report.shots.push(file); };
  const step = async (at, opts = {}) => { const result = await runStep(page, { at, press: [], click: [], wait: 0.2, face: '北', pitch: -0.5, view: 'first', ...opts }, out, report.shots.length + 1, console.log); report.shots.push(...result.shots); };
  const preview = () => page.evaluate(() => window.__office.office.group.getObjectByName('expansion-preview').visible);
  const approach = async () => {
    await page.keyboard.down('KeyW');
    try { await page.waitForFunction(() => window.__office.player.pos.z <= -10.65, null, { timeout: 8000 }); }
    finally { await page.keyboard.up('KeyW'); }
  };
  try {
    if (process.platform === 'darwin') {
      report.memory = execFileSync('memory_pressure', { encoding: 'utf8' }).trim().split('\n').at(-1);
      check('浏览器启动前空闲内存至少 30%', Number(/(\d+)%/.exec(report.memory)?.[1]) >= 30);
    }
    entry = await startInstance({ expansion: true, workers: 0, features: {} });
    report.port = entry.port;
    check('一次性办公室自检通过', (await doctorInstance(entry.port)).ok);
    client = await openClient({ client: 'chromium', base: entry.base, mode: 'herdr', language, size: [1440, 900], log: console.log,
      contextOptions: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 } });
    page = client.page;
    const cookie = readFileSync(path.join(entry.home, 'castle-session.private'), 'utf8'), split = cookie.indexOf('=');
    await page.context().addCookies([{ name: cookie.slice(0, split), value: cookie.slice(split + 1), url: entry.base }]);
    page.on('response', r => { if (r.status() >= 400) (report.httpErrors ??= []).push({ url: r.url(), status: r.status() }); });
    await page.goto(entry.base); watchErrors(page, report.errors); await enter(page, 'herdr', console.log);
    report.webgl = await page.evaluate(() => { const gl = window.__office.renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info'); return { renderer: gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER), dpr: devicePixelRatio, viewport: [innerWidth, innerHeight] }; });
    check('实际像素比为 2', report.webgl.dpr === 2);
    const floor = await page.evaluate(() => window.__office.store.floors.find(f => f.id !== 'lobby')?.id);
    assert.ok(floor, 'temporary native project floor exists');
    report.floor = floor;
    const mid = (WING.minX + WING.maxX) / 2;
    await step(`${mid},-7`, { floor, shot: '01-平时' });
    check('远处没有幽灵桌椅', !await preview());
    await approach();
    check('真实 W 走近后出现幽灵桌椅', await preview());
    // Fix only the camera comparison position after proving real approach.
    await step(`${mid},-10.7`, { shot: '02-走近' });
    report.near = await page.evaluate(() => ({ position: window.__office.player.pos.toArray(), hint: document.querySelector('#hint').innerText,
      ghosts: window.__office.office.group.getObjectByName('expansion-preview').children.length }));
    check('两张幽灵桌椅和简短扩建提示', report.near.ghosts === 2 && /扩建.*\+2|Expand.*\+2/.test(report.near.hint));
    if (!compareOnly) {
      await page.keyboard.down('KeyS');
      try { await page.waitForFunction(() => window.__office.player.pos.z > -9.5, null, { timeout: 8000 }); }
      finally { await page.keyboard.up('KeyS'); }
      check('真实 S 离开后幽灵桌椅隐藏', !await preview()); await shot('03-离开');
      await approach();
      await page.evaluate(() => {
        const o = window.__office;
        window.__expandEvidence = { responses: [], sounds: [], samples: [] };
        o.net.onMessage(m => { if (['plan', 'toast'].includes(m.t)) window.__expandEvidence.responses.push(m); });
        // Observe actual Web Audio synthesis without replacing or silencing any sound.
        const makeOscillator = AudioContext.prototype.createOscillator;
        AudioContext.prototype.createOscillator = function (...args) {
          const oscillator = makeOscillator.apply(this, args), frequency = oscillator.frequency;
          const set = frequency.setValueAtTime.bind(frequency), start = oscillator.start.bind(oscillator);
          let hz;
          frequency.setValueAtTime = (value, when) => { hz = value; return set(value, when); };
          oscillator.start = when => { window.__expandEvidence.sounds.push({ frequency: hz, type: oscillator.type, when, state: this.state }); return start(when); };
          return oscillator;
        };
        const until = performance.now() + 3500;
        const sample = () => { window.__expandEvidence.samples.push({ time: performance.now(), level: o.store.floorPlan.wing,
          desks: [...o.office.desks].filter(([id]) => /^desk-/.test(id)).map(([id, d]) => ({ id, y: d.group.position.y, visible: d.group.visible })) });
          if (performance.now() < until) requestAnimationFrame(sample); };
        requestAnimationFrame(sample);
      });
      await page.keyboard.press('KeyE');
      await page.waitForFunction(() => window.__office.store.floorPlan.wing === 1, null, { timeout: 8000 });
      await shot('04-扩建落地过程');
      await page.waitForFunction(ids => ids.every(id => window.__office.office.desks.get(id)?.group.position.y === 0), WING_DESKS.filter(d => d.wing === 1).map(d => d.id));
      await shot('05-扩建完成');
      check('新增两张真实桌子落地', await page.evaluate(ids => ids.every(id => window.__office.office.desks.get(id)?.group.visible), WING_DESKS.filter(d => d.wing === 1).map(d => d.id)));
      await step(`${mid + 1.4},${wingMinZ(1) + 1.4}`, { face: '315', shot: '06-第二排预览' });
      check('下一排预览跟随后墙', await preview());
      await page.keyboard.press('Shift+KeyE');
      await page.locator('.modal.expand').waitFor();
      await page.waitForFunction(() => document.getAnimations().filter(a => a.effect?.getComputedTiming().iterations !== Infinity && a.effect?.target?.closest?.('.backdrop, .modal')).every(a => a.playState !== 'running'));
      await shot('07-收回窗口');
      await page.locator('.modal.expand .close').click();
      await page.waitForFunction(() => window.__office.player.enabled && !!document.pointerLockElement);
      check('关闭按钮恢复鼠标视角', true);
      await page.keyboard.press('Shift+KeyE'); await page.locator('.modal.expand').waitFor();
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => window.__office.player.enabled && !!document.pointerLockElement);
      check('Esc 恢复鼠标视角', true);
      await page.keyboard.press('KeyE');
      await page.waitForFunction(() => window.__office.store.floorPlan.wing === 2);
      await step(`${mid + 1.4},${wingMinZ(2) + 1.4}`, { face: '315', shot: '08-已满后墙' });
      check('满容量后不画标牌或幽灵桌椅', !await preview());
      // Failure path: send one actual over-capacity request to the isolated server, without altering its state.
      await page.evaluate(() => window.__office.net.send({ t: 'floor.expand' }));
      await page.waitForFunction(() => window.__expandEvidence.responses.some(m => m.t === 'toast' && m.level === 'warn'));
      await page.waitForFunction(() => document.getAnimations().filter(a => a.effect?.getComputedTiming().iterations !== Infinity && a.effect?.target?.closest?.('.ui-toast')).every(a => a.playState !== 'running'));
      await shot('09-满容量请求被拒');
      check('满容量请求被拒且仍只有两排', await page.evaluate(() => window.__office.store.floorPlan.wing === 2));
      await page.keyboard.press('KeyE'); await page.locator('.modal.expand').waitFor();
      await page.locator('.modal.expand footer .btn').first().click();
      await page.waitForFunction(() => window.__office.store.floorPlan.wing === 1);
      await shot('10-收回成功');
      check('原有收回功能保留', await page.evaluate(() => window.__office.store.floorPlan.wing === 1));
      const evidence = await page.evaluate(() => window.__expandEvidence);
      report.responses = evidence.responses; report.sounds = evidence.sounds; report.samples = evidence.samples;
      check('扩建实际合成已有 thunk 的两段音调', report.sounds.some(s => s.frequency === 160 && s.type === 'sine' && s.state === 'running') && report.sounds.some(s => s.frequency === 310 && s.type === 'triangle' && s.state === 'running'));
      const ids = WING_DESKS.filter(d => d.wing === 1).map(d => d.id);
      check('真实渲染帧记录桌子从空中落地', report.samples.some(s => s.desks.some(d => ids.includes(d.id) && d.visible && d.y > 0.05)) && report.samples.some(s => s.level === 1 && ids.every(id => s.desks.some(d => d.id === id && d.y === 0))));
    }
    // The temporary native link session is the legacy shared session, not a room admin account.
    // The existing no-room endpoint refuses it; record that exact response without changing auth.
    report.expectedRoomRefusals = (report.httpErrors ?? []).filter(r => r.status === 403 && new URL(r.url).pathname === '/api/room/session');
    check('无页面异常，只有已有共享会话的房间接口拒绝', report.errors.length === report.expectedRoomRefusals.length && report.errors.every(e => e === '控制台错误：Failed to load resource: the server responded with a status of 403 (Forbidden)') && (report.httpErrors ?? []).length === report.expectedRoomRefusals.length);
    report.result = 'PASS';
  } catch (e) {
    report.failure = e.stack; await shot('失败时画面').catch(() => {}); process.exitCode = 1;
  } finally {
    await client?.close(); report.browserClosed = !!client;
    if (entry) {
      writeFileSync(path.join(out, '服务端.log'), readFileSync(entry.log));
      report.cleanup = { ...await stopInstance(entry.port), listenerAfter: listener(entry.port) ?? null };
      if (!report.cleanup.processGone || !report.cleanup.portFree || !report.cleanup.homeRemoved) { report.result = 'FAIL'; process.exitCode = 1; }
    }
    report.finishedAt = new Date().toISOString(); writeFileSync(path.join(out, '清单.json'), JSON.stringify(report, null, 2));
    console.log(`${report.result} ${out}`);
  }
}
