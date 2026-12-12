// Expansion evidence on a disposable office. Real controls climb the stairs, sit and press J;
// four corner checks retain the real following camera. Named shots use a fixed camera only for furniture detail.
import { chromium } from 'playwright-core';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const [base, out] = process.argv.slice(2);
const u = base && new URL(base);
if (!u || u.hostname !== '127.0.0.1' || !['4751', '4753', '52084'].includes(u.port) || !out) throw new Error('Use the disposable boss office, not 4610');
await mkdir(out, { recursive: true });
const b = await chromium.launch({ headless: true, channel: 'chromium', args: ['--force-device-scale-factor=2', '--window-size=1600,987', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const c = await b.newContext({ viewport: null });
if (u.port === '4751') await c.request.post(`${base}/api/login`, { data: { password: 'test' } });
await c.addInitScript(() => {
  localStorage.setItem('agent-office.profile', JSON.stringify({ name: '老板', color: '#4f86f7', look: { skin: 2, hair: 1, style: 0 } }));
  localStorage.setItem('agent-office.settings', JSON.stringify({ view: 'third', language: 'zh-CN', muted: true, notify: false }));
});
const p = await c.newPage(), errors = [], log = [];
p.on('pageerror', e => errors.push(e.message));
const note = (what, value) => { log.push({ what, value }); console.log(what, JSON.stringify(value)); };
const frames = (n = 12) => p.evaluate(n => new Promise(resolve => { let i = 0; const f = () => ++i >= n ? resolve() : requestAnimationFrame(f); requestAnimationFrame(f); }), n);
const shot = async name => { await frames(); await p.screenshot({ path: `${out}/${name}.png` }); };
const place = async (x, y, z, yaw, pitch = 0.35, dist = 4.5) => {
  await p.evaluate(({ x, y, z, yaw, pitch, dist }) => { const o = window.__office, a = o.player; delete a.updateCamera; a.stand(); a.clearKeys(); a.pos.set(x, y, z); a.vy = 0; a.camYaw = yaw; a.camPitch = pitch; a.camDist = dist; a.updateCamera(true); }, { x, y, z, yaw, pitch, dist });
  await frames();
};
const fixed = async (pos, target) => { await p.evaluate(([pos, target]) => { const o = window.__office; o.player.updateCamera = () => { o.camera.position.set(...pos); o.camera.lookAt(...target); }; o.player.updateCamera(); }, [pos, target]); await frames(); };
const walk = async (tx, tz) => {
  await p.keyboard.down('KeyW');
  try {
    const start = Date.now();
    while (Date.now() - start < 14000) {
      const distance = await p.evaluate(([x, z]) => { const a = window.__office.player; a.camYaw = Math.atan2(a.pos.x - x, a.pos.z - z); return Math.hypot(a.pos.x - x, a.pos.z - z); }, [tx, tz]);
      if (distance < 0.22) return;
      await p.waitForTimeout(80);
    }
    throw new Error(`blocked walking to ${tx},${tz}`);
  } finally { await p.keyboard.up('KeyW'); }
};
try {
  await p.goto(base);
  await p.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'), null, { timeout: 90000 });
  await p.evaluate(() => { document.querySelector('.elevator .close')?.click(); window.__office.sky.show({ hour: 11, weather: 'clear' }); });
  await p.keyboard.press('Escape');
  assert.equal(await p.evaluate(() => devicePixelRatio), 2);
  const chair = await p.evaluate(() => { const s = window.__office.office.interactables.find(i => i.seatId === 'boss-chair'); return { x: s.x, y: s.y, z: s.z }; });
  const yaw = await p.evaluate(() => window.__bossOffice.desk.screen.parent.rotation.y);
  // A fixture positions the player at the foot; W then follows the actual stair colliders into the room.
  await place(2.5, 0, 12.05, -Math.PI / 2);
  await shot('01-楼梯脚');
  await walk(9.7, 12.05);
  const upstairs = await p.evaluate(() => window.__office.player.pos.toArray());
  assert.ok(Math.abs(upstairs[1] - 3) < 0.05);
  note('climbed the original stairs with W', upstairs);
  await place(9.7, 3, 12.05, -Math.PI / 2, 0.2, 2.6);
  await shot('02-扩建后同角度入口');
  await walk(10.9, 11.58);
  await shot('03-入口走到办公桌前');
  await place(13.2, 3, 8.3, 0, 0.4, 5);
  await fixed([16.9, 5.25, 8.5], [12.6, 3.65, 4.9]);
  await shot('04-会客区');
  await fixed([11, 4.8, 6.5], [14.2, 3.95, 2.65]);
  await shot('05-书架和奖杯柜');
  await place(chair.x, chair.y, chair.z, yaw, 0.3, 3.5);
  await p.keyboard.press('KeyE');
  await p.waitForFunction(() => window.__office.player.seat?.seatId === 'boss-chair');
  await shot('06-坐在老板椅上');
  note('E sits in relocated chair', await p.evaluate(() => window.__office.player.seat.seatId));
  await p.waitForFunction(() => window.__bossOffice.web.ready(), null, { timeout: 30000 });
  await p.keyboard.press('KeyJ');
  await p.waitForSelector('.balatro-layer.shown');
  await p.waitForFunction(() => document.querySelector('.balatro-frame')?.contentDocument?.getElementById('loadingCanvas')?.style.display === 'none', null, { timeout: 120000 });
  await p.waitForTimeout(20000);
  await shot('07-老板椅按J打开小丑牌');
  await p.evaluate(() => document.querySelector('.balatro-window .close')?.click());
  await p.waitForFunction(() => !document.querySelector('.balatro-layer.shown'));
  note('J opens and close hides the game', true);
  for (const [name, x, z] of [['西北', 9.7, 3.55], ['东北', 17.25, 3.4], ['东南', 16.65, 12.2], ['西南', 9.7, 12.2]]) {
    // The boom points into the room, using the unmodified following camera and collision clipping.
    const inward = Math.atan2(13.5 - x, 7.5 - z);
    await place(x, 3, z, inward, 0.35, 4.2);
    assert.equal(await p.evaluate(() => { const a = window.__office.player; return a.fits(a.pos.x, a.pos.z, a.pos.y); }), true, 'the corner is a valid standing position');
    const view = await p.evaluate(() => { const o = window.__office; const v = o.player.pos.clone(); v.y += 1; v.project(o.camera); return { projected: v.toArray(), camera: o.camera.position.toArray(), player: o.player.pos.toArray(), distance: o.camera.position.distanceTo(o.player.pos) }; });
    assert.ok(Math.abs(view.projected[0]) < 0.9 && Math.abs(view.projected[1]) < 0.9 && view.projected[2] < 1);
    assert.ok(view.distance > 1.5, 'camera has room behind the player');
    note(`corner ${name}`, view);
    await shot(`08-第三人称-${name}`);
  }
  await place(8, 0, 3.5, Math.PI, 0.4, 5);
  await fixed([7.6, 1.7, 1.2], [11.8, 2.55, 8.5]);
  await shot('09-楼下主通道看阁楼');
  await p.goto(`${base}/?overview`);
  await p.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'), null, { timeout: 90000 });
  await p.waitForFunction(() => window.__office.office.group.getObjectByName('boss-office-loft')?.visible === false);
  if (await p.evaluate(() => window.__office.store.workers.size > 0)) {
    await p.waitForFunction(() => window.__office.workerViews.size > 0 && window.__office.arrivals.walkers.length === 0, null, { timeout: 60000 });
    const people = await p.evaluate(() => [...window.__office.workerViews.values()].map(v => {
      const root = v.model.root, at = root.getWorldPosition(root.position.clone());
      at.y += 0.8;
      at.project(window.__office.camera);
      return { visible: root.visible, projected: at.toArray() };
    }));
    assert.ok(people.some(v => v.visible && Math.abs(v.projected[0]) < 0.9 && Math.abs(v.projected[1]) < 0.9 && v.projected[2] < 1), 'an employee is visible inside the overview frame');
    note('overview employees on screen', people);
  }
  await frames(40);
  await shot('10-俯视楼下');
  const visible = await p.evaluate(() => ({ loft: window.__office.office.group.getObjectByName('boss-office-loft').visible, desks: window.__office.office.desks.size, workers: window.__office.store.workers.size }));
  note('overview cutaway', visible);
  assert.equal(visible.loft, false);
  assert.deepEqual(errors, []);
} catch (e) {
  note('failure', String(e));
  await shot('失败现场').catch(() => {});
  process.exitCode = 1;
} finally {
  await writeFile(`${out}/走查记录.json`, JSON.stringify({ log, errors }, null, 2));
  await b.close();
}
