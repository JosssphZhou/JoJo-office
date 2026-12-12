// Headless end-to-end evidence on a disposable local herdr office; never sends replies or launches agents.
import { chromium } from 'playwright-core';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const [base, out, mode = 'fixed'] = process.argv.slice(2);
if (!base || !out || new URL(base).port !== '4696' || new URL(base).hostname !== '127.0.0.1') throw new Error('Use the isolated office on 127.0.0.1:4696');
await mkdir(out, { recursive: true });
// The separate headless shell rejects pointer lock on macOS. Use full Chromium's headless mode.
const browser = await chromium.launch({ headless: true, channel: 'chromium' });
const context = await browser.newContext({ locale: 'zh-CN', viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
await context.addInitScript(() => {
  if (!localStorage.getItem('agent-office.profile')) localStorage.setItem('agent-office.profile', JSON.stringify({ name: '视角排查', color: '#4f86f7', look: { skin: 2, hair: 1, style: 0 } }));
  window.__locks = [];
  const request = Element.prototype.requestPointerLock;
  Element.prototype.requestPointerLock = function(...args) {
    const result = request.apply(this, args);
    result?.then(() => window.__locks.push('acquired'), e => window.__locks.push(String(e)));
    return result;
  };
});
const page = await context.newPage();
page.setDefaultTimeout(15000);
const checks = [], errors = [];
page.on('pageerror', e => errors.push(e.message));
const state = () => page.evaluate(() => {
  const o = window.__office, p = o.player;
  return { view: p.view, pos: p.pos.toArray(), camera: o.camera.position.toArray(), yaw: p.camYaw, pitch: p.camPitch, lookPitch: p.lookPitch, facing: p.facing, enabled: p.enabled, locked: p.locked, canLock: p.canLock, locks: window.__locks, body: o.me.root.visible, seat: p.seat?.seatId, floor: o.store.floor };
});
const shot = name => page.screenshot({ path: `${out}/${name}.png` });
const check = async (name, run) => {
  if (process.env.OFFICE_CASE && !name.includes(process.env.OFFICE_CASE)) return;
  try { const detail = await run(); checks.push({ name, status: 'pass', detail }); }
  catch (e) {
    checks.push({ name, status: 'fail', error: String(e), state: await state().catch(() => null) });
    await shot(`${name}-failure`).catch(() => {});
    await page.keyboard.up('KeyW'); await page.mouse.up();
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    if ((await state()).view === 'first') {
      await setView('third'); await page.locator('.settings .close').press('Enter');
    }
  }
  console.log(JSON.stringify(checks.at(-1)));
  await writeFile(`${out}/progress.json`, JSON.stringify({ checks, errors }, null, 2));
};
const ready = async () => {
  await page.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'));
  if (await page.locator('.elevator .close').isVisible()) await page.locator('.elevator .close').click();
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__office.player.enabled);
};
const menu = async name => {
  await page.keyboard.press('Tab');
  await page.getByRole('menuitem', { name: new RegExp(name) }).press('Enter');
};
const setView = async view => {
  await menu('设置');
  await page.getByRole('radio', { name: view === 'first' ? /第一人称/ : /第三人称/ }).press('Enter');
};
// Skip walking across the whole room, but keep E, the interaction registry and server replies real.
const approach = async (kind, seatId) => {
  const frame = await page.evaluate(({ kind, seatId }) => {
    const o = window.__office, p = o.player;
    const it = o.office.interactables.find(i => i.kind === kind && (!seatId || i.seatId === seatId));
    if (!it) throw new Error(`Missing interaction ${kind} ${seatId ?? ''}`);
    p.stand(); p.clearKeys(); p.pos.set(it.x - (kind === 'projector' ? 0.5 : 0), it.y ?? 0, it.z + (kind === 'projector' ? 0 : 0.2)); p.vy = 0; p.camYaw = 0; p.updateCamera(true);
    return o.renderer.info.render.frame;
  }, { kind, seatId });
  await page.waitForFunction(n => window.__office.renderer.info.render.frame > n + 4, frame);
  await page.keyboard.press('KeyE');
};
try {
  await page.goto(base);
  await ready();
  await shot('00-arrival');
  await check('settings-roundtrip', async () => {
    await page.evaluate(() => { const p = window.__office.player; p.pos.set(0, 0, 0); p.camYaw = 0.7; p.camPitch = 0.6; p.updateCamera(true); });
    const before = await state();
    await setView('first');
    await shot('01-first-settings');
    const first = await state();
    await page.getByRole('radio', { name: /第三人称/ }).press('Enter');
    await page.locator('.settings .close').press('Enter');
    const after = await state();
    await shot('02-third-return');
    assert.ok(Math.abs(first.lookPitch + before.pitch) < 1e-6, 'view switch resets vertical heading');
    assert.ok(Math.abs(after.yaw - before.yaw) < 1e-6, 'view switch resets yaw');
    return { before, first, after };
  });
  // Reset through the actual Settings UI even if a baseline assertion failed.
  if (await page.locator('.settings').isVisible()) await page.keyboard.press('Escape');
  await check('orbit-and-zoom', async () => {
    const before = await state();
    await page.mouse.move(710, 690); await page.mouse.down(); await page.mouse.move(860, 740, { steps: 12 }); await page.mouse.up();
    const after = await state();
    assert.ok(Math.abs(after.yaw - before.yaw) > 0.4);
    const distance = await page.evaluate(() => window.__office.player.camDist);
    await page.mouse.wheel(0, -200);
    await page.waitForFunction(d => window.__office.player.camDist < d, distance);
    await shot('03-orbit-zoom');
    return { before, after };
  });
  await check('modal-during-orbit', async () => {
    await page.mouse.move(710, 690); await page.mouse.down();
    await page.keyboard.press('Tab');
    const before = await state();
    await page.mouse.move(900, 760, { steps: 8 });
    const during = await state();
    await page.mouse.up(); await page.keyboard.press('Escape');
    await shot('04-modal-orbit-return');
    assert.equal(during.yaw, before.yaw, 'camera keeps orbiting beneath menu');
    return { before, during, after: await state() };
  });
  for (const id of ['couch', 'lounge-beanbag-1', 'boss-chair']) await check(`seat-${id}`, async () => {
    await approach('seat', id);
    await page.waitForFunction(id => window.__office.player.seat?.seatId === id, id);
    const sitting = await state(); await shot(`seat-${id}`);
    await page.keyboard.down('KeyW');
    await page.waitForFunction(() => !window.__office.player.seat);
    await page.keyboard.up('KeyW');
    await shot(`stand-${id}`);
    assert.equal((await state()).enabled, true); return { sitting, standing: await state() };
  });
  await check('seated-view-roundtrip', async () => {
    await approach('seat', 'couch');
    await page.waitForFunction(() => window.__office.player.seat?.seatId === 'couch');
    await setView('first'); await page.locator('.settings .close').press('Enter');
    await page.waitForFunction(() => window.__office.player.locked);
    await page.mouse.move(140, 0);
    await page.waitForTimeout(200);
    const first = await state();
    await setView('third'); await page.locator('.settings .close').press('Enter');
    const third = await state(); await shot('seated-view-return');
    await page.keyboard.press('KeyW');
    assert.ok(Math.abs(first.yaw - third.yaw) < 1e-6, 'seated switch points toward body instead of head');
    return { first, third };
  });
  await check('boss-screen-close', async () => {
    await approach('seat', 'boss-chair');
    await page.waitForFunction(() => window.__office.player.seat?.seatId === 'boss-chair');
    const before = await state(); await page.keyboard.press('KeyE');
    await page.locator('.arcade').waitFor(); await shot('boss-screen-open');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !window.__office.arcade.zoomed);
    await page.waitForTimeout(500); const after = await state(); await shot('boss-screen-close');
    assert.equal(after.enabled, true); assert.equal(after.view, before.view);
    await page.keyboard.press('KeyW'); return { before, after };
  });
  await check('whiteboard-close', async () => {
    await menu('白板');
    await page.waitForFunction(() => !window.__office.player.enabled);
    await shot('whiteboard-open'); await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.__office.player.enabled);
    await shot('whiteboard-close'); return await state();
  });
  await check('projector-fullscreen-close', async () => {
    await page.waitForFunction(() => [...document.querySelectorAll('body > video')].some(v => v.readyState >= 2 && !v.error));
    await approach('projector');
    await page.locator('.projector-overlay.open').waitFor();
    const opened = await state(); await shot('projector-open');
    await page.keyboard.down('KeyW'); await page.waitForTimeout(350); await page.keyboard.up('KeyW');
    const during = await state();
    await page.locator('.projector-close').click();
    await page.waitForFunction(() => !document.querySelector('.projector-overlay.open'));
    await shot('projector-close');
    assert.equal(opened.enabled, false, 'full-screen video must suspend player controls');
    assert.deepEqual(during.pos, opened.pos, 'W must not move the hidden player');
    return { opened, during, closed: await state() };
  });
  await check('staff-card-close', async () => {
    const point = await page.evaluate(async () => {
      const o = window.__office, p = o.player;
      const v = [...o.workerViews.values()][0];
      if (!v) throw new Error('No real herdr employee is present');
      const at = v.model.root.getWorldPosition(p.pos.clone());
      p.stand(); p.pos.set(at.x, 0, at.z + 3); p.camYaw = 0; p.camPitch = 0.25; p.camDist = 5; p.updateCamera(true);
      o.camera.updateMatrixWorld(); at.y += 0.7; at.project(o.camera);
      return { x: (at.x + 1) * innerWidth / 2, y: (1 - at.y) * innerHeight / 2 };
    });
    await page.mouse.click(point.x, point.y);
    await page.locator('.staff-card').waitFor(); await shot('staff-card-open');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.staff-card') && window.__office.player.enabled);
    await shot('staff-card-close'); return await state();
  });
  await check('interior-wall', async () => {
    const result = await page.evaluate(() => {
      const o = window.__office, p = o.player;
      const wall = p.colliders.find(c => c.bottom === 3 && c.top === 99 && c.minX < 14 && c.maxX > 14 && c.maxZ - c.minZ < 0.5);
      if (!wall) throw new Error('Boss room wall is absent');
      p.stand(); p.pos.set(14, 3, wall.maxZ + 2); p.camYaw = Math.PI; p.camPitch = 0.15; p.camDist = 7.5; p.updateCamera(true);
      return { wall, camera: o.camera.position.toArray() };
    });
    await shot('interior-wall');
    assert.ok(result.camera[2] > result.wall.maxZ, 'camera crosses the boss room wall'); return result;
  });
  await check('elevator', async () => {
    const before = await state(); await approach('elevator');
    const floors = page.locator('.elevator .floor-btn:not(:disabled)');
    await floors.first().press('Enter');
    await page.waitForFunction(old => window.__office.store.floor !== old && window.__office.player.enabled, before.floor);
    await page.waitForTimeout(600); await shot('elevator-arrived'); const after = await state(); assert.equal(after.view, 'third'); return { before, after };
  });
  await check('ladder', async () => {
    const before = await state();
    await approach('ladder'); await page.waitForFunction(() => window.__office.climber.active);
    await page.keyboard.down('KeyW');
    await page.waitForTimeout(1100); await shot('ladder-climbing');
    await page.waitForFunction(old => window.__office.store.floor !== old, before.floor);
    await page.keyboard.up('KeyW');
    await page.waitForFunction(() => !window.__office.climber.active);
    await shot('ladder-return'); return await state();
  });
  await check('car-return', async () => {
    const frame = await page.evaluate(() => {
      const o = window.__office, c = o.office.cars.cars[0], p = o.player;
      p.stand(); p.pos.set(c.pose.x + 1.3, p.street, c.pose.z); p.camYaw = 0; p.updateCamera(true);
      return o.renderer.info.render.frame;
    });
    await page.waitForFunction(n => window.__office.renderer.info.render.frame > n + 4, frame);
    await page.keyboard.press('KeyE'); await page.waitForFunction(() => window.__office.driver.active);
    await shot('car-enter'); await page.keyboard.down('KeyW'); await page.waitForTimeout(400); await page.keyboard.up('KeyW');
    await page.keyboard.press('KeyE'); await page.waitForFunction(() => !window.__office.driver.active && !window.__office.player.rig);
    await shot('car-return'); return await state();
  });
  await check('refresh', async () => {
    await page.reload(); await ready(); const s = await state(); await shot('05-refreshed');
    assert.equal(s.view, 'third'); assert.equal(s.enabled, true); return s;
  });
  await check('overview-return', async () => {
    await page.goto(`${base}/?overview`);
    await page.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'));
    await shot('06-overview');
    await page.goto(base); await ready(); await shot('07-normal-return');
    const s = await state(); assert.equal(s.enabled, true); assert.equal(s.view, 'third'); return s;
  });
} finally {
  await writeFile(`${out}/results.json`, JSON.stringify({ mode, checks, errors, setup: 'Fresh browser profile is synthetic; office and employees come from the real herdr observer. Player positioning is prepared through the existing __office diagnostic handle; interactions use actual UI.' }, null, 2));
  await browser.close();
}
console.log(JSON.stringify({ checks, errors }, null, 2));
if (mode === 'fixed') assert.equal(checks.filter(c => c.status === 'fail').length, 0);
