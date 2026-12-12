// Evidence on an npm run verify disposable office only. Departure/back use the task-authorized
// BossShow debug entry, so no notification or presence change ever reaches the real office.
// node tests/browser/bike-road-loop.mjs http://127.0.0.1:4770 /absolute/new-evidence [--baseline]
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const [base, out, flag] = process.argv.slice(2);
const url = new URL(base);
assert.equal(url.hostname, '127.0.0.1');
assert.ok(Number(url.port) >= 4770 && Number(url.port) <= 4799, 'verify instance ports only');
assert.ok(out && path.isAbsolute(out));
await mkdir(out, { recursive: true });
const free = Number(/(\d+)%/.exec(execFileSync('memory_pressure', { encoding: 'utf8' }).split('\n').find(s => s.includes('free percentage')))[1]);
assert.ok(free >= 30, `free memory ${free}%`);
const sourceCommit = execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
const baseline = flag === '--baseline', log = [], errors = [];
const browser = await chromium.launch({ headless: true, channel: 'chromium', args: ['--force-device-scale-factor=2', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
let video;
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, locale: 'zh-CN', ...(!baseline ? { recordVideo: { dir: out, size: { width: 2560, height: 1600 } } } : {}) });
  await context.addInitScript(() => localStorage.setItem('agent-office.profile', JSON.stringify({ name: '国王', color: '#4f86f7', look: { skin: 2, hair: 1, style: 0 } })));
  const videoStarted = Date.now();
  const page = await context.newPage();
  video = page.video();
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(base);
  await page.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'), null, { timeout: 90_000 });
  if (await page.locator('.elevator .close').isVisible().catch(() => false)) await page.locator('.elevator .close').click();
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__office.me.root.getObjectByName('king_cape'));
  await page.evaluate(() => window.__office.sky.show({hour:12,weather:'clear',intensity:0}));
  const webgl = await page.evaluate(() => {
    const gl = window.__office.renderer.getContext(), e = gl.getExtension('WEBGL_debug_renderer_info');
    return { dpr: devicePixelRatio, renderer: gl.getParameter(e.UNMASKED_RENDERER_WEBGL), vendor: gl.getParameter(e.UNMASKED_VENDOR_WEBGL), width: innerWidth, height: innerHeight };
  });
  assert.equal(webgl.dpr, 2);
  log.push({ webgl, debug: '模拟 herdr 员工；定位、离开和回来用 window.__office/BossShow 调试入口；无真实离开通知。录屏用生产骑行镜头，光照用现有调试入口设为晴天中午。' });
  const state = () => page.evaluate(() => {
    const o = window.__office, a = o.away.show.actor;
    return { beat: a.beat, active: a.active, onBike: a.onBike, position: a.position.toArray(), heading: a.person.root.rotation.y, progress: a.progress, original: o.me.root.visible, parked: o.office.away.bike.visible };
  });
  const shot = async name => { assert.equal(await page.locator('.modal:visible, .backdrop:visible, .elevator:visible').count(),0,'no window obstructs evidence'); await page.screenshot({ path: path.join(out, `${name}.png`) }); log.push({ shot: name, state: await state() }); };
  async function leave() {
    await page.evaluate(() => {
      const o = window.__office;
      o.away.show.actor.stop();
      o.player.stand(); o.player.clearKeys(); o.player.view = 'third';
      o.player.camYaw = 1.2; o.player.camPitch = .3; o.player.camDist = 5;
      o.player.pos.set(4.6, o.office.away.bikeSpot.y, -12); o.player.vy = 0;
      o.me.root.position.copy(o.player.pos);
      o.store.away = { name: '国王', status: { state: 'ride', since: 2, until: null } };
      o.office.away.setOn(true, true); o.office.away.show('ride', '');
      o.away.show.rest = 'here'; o.away.show.change('ride', true);
    });
    await page.waitForFunction(() => window.__office.away.show.actor.person.root.getObjectByName('king_cape'));
    if (!baseline) await page.waitForFunction(() => window.__office.away.show.actor.person.root.getObjectByName('road-bike')?.userData.loaded);
  }
  async function closeView(name) {
    await page.evaluate(() => {
      const o = window.__office, a = o.away.show.actor;
      // A still is taken at the same three-second stage and same camera in both builds.
      o.away.show.tick = () => { o.me.root.visible = false; };
      for (let i = 0; i < 180; i++) a.step(1 / 60, i / 60);
      o.scene.onBeforeRender = () => {
        const p = a.position; o.camera.position.set(p.x + 3.5, p.y + 1.7, p.z + 1.5);
        o.camera.lookAt(p.x, p.y + 1.1, p.z); o.camera.updateMatrixWorld(true);
      };
    });
    await page.waitForTimeout(300);
    await shot(name);
    if (!baseline) {
      const contacts = await page.evaluate(() => {
        const o = window.__office, a = o.away.show.actor, rig = a.person.rig;
        const bike = rig.root.getObjectByName('road-bike');
        let hands = 0, soles = 0;
        const v = rig.root.position.clone(), at = v.clone(), target = v.clone();
        for (let i = 0; i < 360; i++) {
          a.step(1/60, i/60); rig.root.updateMatrixWorld(true);
          for (const [arm,side] of [[rig.armL,-1],[rig.armR,1]]) {
            at.set(0,-.38,0); arm.localToWorld(at);
            target.set(.662,.893,-side*.239); bike.localToWorld(target);
            hands=Math.max(hands,at.distanceTo(target));
          }
          for (const [leg,index] of [[rig.legL,0],[rig.legR,1]]) {
            const knee=leg.children.filter(c=>c.isGroup)[1];
            at.set(0,-.31,0); knee.localToWorld(at);
            bike.getObjectByName('pedal-'+index).getWorldPosition(target); target.y+=.006;
            soles=Math.max(soles,at.distanceTo(target));
          }
        }
        return { maxHandMeters:hands,maxSoleMeters:soles,sampledFrames:360 };
      });
      assert.ok(contacts.maxHandMeters<.01); assert.ok(contacts.maxSoleMeters<.01);
      log.push({contactMeasurements:contacts});
    }
  }
  await leave();
  if (baseline) {
    await closeView('旧车-近景');
  } else {
    const started = Date.now();
    for (const [target, name] of [[2, '01-上车'], [6, '02-出车库'], [11, '03-并入公路'], [20, '04-公路骑行'], [45, '04b-公路弯道'], [55, '04c-转完公路弯']]) {
      await page.waitForTimeout(Math.max(0, started + target * 1000 - Date.now()));
      await shot(name);
    }
    log.push({ videoWindow: { offset: (started - videoStarted) / 1000, seconds: 20, extendedSeconds:55 }, state: await state() });
    assert.equal((await state()).beat, 'ride-loop');
    assert.equal((await state()).original, false);
    assert.equal((await state()).parked, false);
    // Step the real controller ahead on its real route for a far-road bend and two complete laps.
    const route = await page.evaluate(() => {
      const o = window.__office, show = o.away.show, a = show.actor;
      let laps = 0, previous = a.progress;
      for (let i = 0; i < 60 * 600; i++) { show.tick(1 / 60, 20 + i / 60); if (a.progress < previous) laps++; previous = a.progress; }
      return { laps, position: a.position.toArray(), beat: a.beat };
    });
    assert.ok(route.laps >= 2); log.push({ acceleratedAnimation: route });
    await shot('05-绕圈后仍在公路');
    const before = await state();
    await page.evaluate(() => { const o = window.__office; o.store.away.status.state = 'here'; o.office.away.show('here', ''); o.away.show.change('here', true); });
    const after = await state();
    assert.ok(Math.hypot(...after.position.map((n, i) => n - before.position[i])) < .01);
    log.push({ returningWithoutTeleport: { before, after } });
    await page.evaluate(() => { const s = window.__office.away.show; for (let i = 0; i < 60 * 360 && s.actor.active; i++) s.tick(1 / 60, 620 + i / 60); });
    assert.equal((await state()).active, false);
    await page.waitForTimeout(300);
    await shot('06-回车库下车');
    // Interrupted departure is the second failure path, before they have reached the road.
    await leave(); await page.waitForTimeout(800);
    await page.evaluate(() => { const o = window.__office; o.store.away.status.state = 'here'; o.office.away.show('here', ''); o.away.show.change('here', true); });
    await page.evaluate(() => { const s = window.__office.away.show; for (let i = 0; i < 60 * 20 && s.actor.active; i++) s.tick(1 / 60, i / 60); });
    assert.equal((await state()).active, false);
    await shot('07-中途回来'); log.push({failedPath:'骑车离开尚未上公路便回来：终止离开，回原处，车库车恢复',state:await state()});
    // A freshly arriving page uses the same non-live change entry as the welcome/floor snapshot.
    await page.evaluate(() => { const o = window.__office; o.away.show.change('ride', false); });
    assert.equal((await state()).beat, 'ride-loop');
    await page.waitForTimeout(500);
    await shot('08-刷新状态继续骑行');
    await leave();
    await closeView('新车-近景');
  }
  assert.deepEqual(errors, [], 'no page or model errors');
  await context.close();
  if (video) { const file = await video.path(); log.push({ rawVideo: file }); }
} catch (error) {
  log.push({ failure: error.stack }); throw error;
} finally {
  await browser.close();
  await writeFile(path.join(out, '清单.json'), JSON.stringify({ base, sourceCommit, baseline, log, errors, browserClosed: true }, null, 2));
}
