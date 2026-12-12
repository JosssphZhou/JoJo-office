// Disposable lobby evidence. Camera placement is debug-only; E and walking use real keys.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { enter, openClient, runStep, watchErrors } from './drive.mjs';
import { doctorInstance, listener, startInstance, stopInstance } from './instances.mjs';

async function overhead(page) {
  await page.evaluate(() => {
    const o = window.__office;
    o.hands.scene.visible = false;
    o.scene.updateMatrixWorld(true);
    o.scene.getObjectByName('office-tower').visible = false;
    o.scene.traverse(m => {
      if (!m.isMesh || !m.geometry) return;
      m.geometry.computeBoundingBox();
      const b = m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld);
      if (b.min.y > 6.6) m.visible = false;
    });
    o.player.updateCamera = () => {
      o.camera.position.set(0, 34, 22);
      o.camera.fov = 48;
      o.camera.lookAt(0, 0, -1);
      o.camera.updateProjectionMatrix();
    };
  });
  await page.waitForTimeout(500);
}

export async function verifyLobby(args) {
  const baseline = args.includes('--baseline');
  const i = args.indexOf('--out');
  assert.ok(i >= 0 && args[i + 1], '--out 新目录 is required');
  const out = path.resolve(args[i + 1]);
  mkdirSync(path.dirname(out), { recursive: true });
  mkdirSync(out);
  const report = { result: 'FAIL', baseline, startedAt: new Date().toISOString(), errors: [], shots: [], checks: [], samples: [],
    boundary: '隔离 herdr 模拟实例；镜头和起点为调试定位，E 与 W 为真实键盘；不连接真实 PR 或 herdr' };
  let entry, client, page;
  const shot = async name => {
    const file = path.join(out, `${name}.png`);
    await page.screenshot({ path: file, timeout: 10000 });
    report.shots.push(file);
  };
  const check = (name, ok) => { report.checks.push({ name, ok }); assert.ok(ok, name); console.log(`通过：${name}`); };
  try {
    entry = await startInstance({ mode: 'herdr', workers: 6, projects: 2, features: { king: '国王' } });
    check('实例自检', (await doctorInstance(entry.port)).ok);
    client = await openClient({ client: 'chromium', base: entry.base, mode: entry.mode, size: [1440, 900], log: console.log });
    page = client.page;
    watchErrors(page, report.errors);
    await enter(page, entry.mode, console.log);
    report.webgl = await page.evaluate(() => {
      const gl = window.__office.renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info');
      return { renderer: gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER), dpr: devicePixelRatio, size: [innerWidth, innerHeight] };
    });
    check('实际像素比为 2', report.webgl.dpr === 2);
    await overhead(page);
    await shot(baseline ? '01-大厅俯视改前' : '01-大厅俯视改后');
    if (!baseline) {
      // Reload restores the ordinary camera and geometry before driving real input.
      await page.reload();
      await enter(page, entry.mode, console.log);
      report.closeup = await runStep(page, { at: '铜锣', press: [], click: [], wait: 0, shot: '02-铜锣靠墙近景' }, out, 2, console.log);
      check('铜锣提示和 E 入口存在', /铜锣/.test(await page.locator('#hint').innerText()));
      report.celebrationFloor = 'demo-project';
      await runStep(page, { at: '铜锣', floor: report.celebrationFloor, press: [], click: [], wait: 0, shot: '02-项目楼层庆祝入口' }, out, 3, console.log);
      await page.evaluate(() => {
        window.__verifyGong = [];
        window.__office.net.onMessage(msg => { if (msg.t === 'gong') window.__verifyGong.push(msg); });
      });
      await page.keyboard.press('KeyE');
      await page.waitForFunction(() => window.__verifyGong.some(m => m.why === 'hit'), null, { timeout: 10000 });
      report.gongResponses = await page.evaluate(() => window.__verifyGong);
      check('真实 E 收到服务端敲锣广播', report.gongResponses.some(m => m.why === 'hit'));
      await overhead(page);
      const start = Date.now();
      const dance = await page.evaluate(() => {
        const [id, v] = [...window.__office.workerViews].find(([, v]) => v.model.dancing);
        const up = v.model.dancing.stage.approachSeconds;
        return { id, up, total: up * 2 + 8 * 60 / 140 };
      });
      report.danceTiming = dance;
      // Capture the whole animation by its observed simulation progress. Software rendering clamps dt;
      // a fixed ten wall-clock frames can stop halfway through the walk. Each step must advance in 30s.
      for (let at = 1; at <= Math.ceil(dance.total); at++) {
        await page.waitForFunction(({ id, at }) => {
          const d = window.__office.workerViews.get(id)?.model.dancing;
          return !d || d.t >= at;
        }, { id: dance.id, at }, { timeout: 30000 });
        report.samples.push(await page.evaluate(() => [...window.__office.workerViews].map(([id, v]) => {
          const root = v.model.root; root.updateWorldMatrix(true, false);
          const e = root.matrixWorld.elements;
          const d = v.model.dancing;
          return { id, local: root.position.toArray(), world: [e[12], e[13], e[14]], dancing: !!d,
            simulationSeconds: d?.t ?? null, approachSeconds: d?.stage.approachSeconds ?? null, lift: v.model.body.position.y };
        })));
        await shot(`03-庆祝-${String(Date.now() - start).padStart(5, '0')}ms`);
      }
      check('E 后员工实际进入庆祝动画', report.samples.some(s => s.some(v => v.dancing)));
      check('员工实际来到铜锣前并开始跳舞', report.samples.some(s => s.filter(v => v.dancing && v.simulationSeconds >= v.approachSeconds && v.world[0] > 9.7 && v.world[2] < -7).length >= 2));
      await page.waitForFunction(() => [...window.__office.workerViews.values()].every(v => !v.model.dancing), null, { timeout: 30000 });
      check('庆祝后员工回到原座位', await page.evaluate(() => [...window.__office.workerViews.values()].every(v => v.model.root.position.length() < 0.01)));
      await shot('04-庆祝结束');
      await page.reload();
      await enter(page, entry.mode, console.log);
      for (const floor of ['大厅', 'demo-project', 'demo-project-2']) {
        await runStep(page, { at: '11.6,-10.1', floor, face: '南', view: 'first', press: [], click: [], wait: 0, shot: `05-${floor}-原位置起点` }, out, 5, console.log);
        const before = await page.evaluate(() => ({ floor: window.__office.store.floor, z: window.__office.player.pos.z }));
        const walk = { floor, startedAt: new Date().toISOString(), progress: [] };
        report.checks.push(walk);
        await page.keyboard.down('KeyW');
        // Require measurable progress at every half metre with the original eight-second limit.
        // W stays held for the whole crossing; a collision cannot be hidden by a longer timeout.
        try {
          for (let z = before.z + 0.5; z < -7.4 + 0.5; z += 0.5) {
            const target = Math.min(z, -7.4);
            await page.waitForFunction(target => window.__office.player.pos.z > target, target, { timeout: 8000 });
            walk.progress.push(await page.evaluate(() => ({ at: new Date().toISOString(), floor: window.__office.store.floor, position: window.__office.player.pos.toArray(), climbing: window.__office.climber.active })));
            check(`${floor} W 位移推进到 ${target.toFixed(1)}`, walk.progress.at(-1).floor === before.floor && Math.abs(walk.progress.at(-1).position[1]) < 0.05 && !walk.progress.at(-1).climbing);
            if (target === -7.4) break;
          }
        }
        finally { await page.keyboard.up('KeyW'); }
        const after = await page.evaluate(() => ({ floor: window.__office.store.floor, position: window.__office.player.pos.toArray(), climbing: window.__office.climber.active, hint: document.querySelector('#hint').innerText, kinds: window.__office.office.interactables.map(i => i.kind) }));
        report.checks.push({ floor, before, after });
        check(`${floor} 真实 W 穿过原滑杆位置且不掉层`, before.floor === after.floor && Math.abs(after.position[1]) < 0.05 && !after.climbing);
        check(`${floor} 没有滑杆交互或提示`, !after.kinds.includes('pole') && !/滑杆/.test(after.hint));
        await shot(`06-${floor}-原位置走过`);
      }
    }
    check('页面无错误', report.errors.length === 0);
    report.result = 'PASS';
  } catch (e) {
    report.failure = e.stack;
    report.failureState = await page?.evaluate(() => ({ floor: window.__office.store.floor, position: window.__office.player.pos.toArray(), moving: window.__office.player.moving, hint: document.querySelector('#hint').innerText })).catch(() => null);
    await shot('失败时画面').catch(() => {});
    process.exitCode = 1;
  } finally {
    await client?.close();
    if (entry) {
      writeFileSync(path.join(out, '服务端.log'), readFileSync(entry.log));
      report.cleanup = { ...await stopInstance(entry.port), listenerAfter: listener(entry.port) ?? null };
      if (!report.cleanup.processGone || !report.cleanup.portFree || !report.cleanup.homeRemoved) { report.result = 'FAIL'; process.exitCode = 1; }
    }
    report.finishedAt = new Date().toISOString();
    writeFileSync(path.join(out, '清单.json'), JSON.stringify(report, null, 2));
    console.log(`${report.result} ${out}`);
  }
}
