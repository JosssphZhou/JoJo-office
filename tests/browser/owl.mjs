// The owl (features/owl) in a real browser, against the task's own office on 127.0.0.1:4724 (never the
// live one): its look from every side, the boss coming up to the loft, waiting on the boss's desk, its
// staff card, and each errand frame by frame. The office and the main conversation are the real herdr
// observer's; the errands are put on screen with __owl.show (what the server would send), with the
// server's own owl messages held back meanwhile so they don't cut in. Nothing is sent to any pane.
//
//   node tests/browser/owl.mjs http://127.0.0.1:4724 <evidence folder> [all|deliver|many|review|merge]
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright-core';
async function open({ width = 1280, height = 860, view = 'third', name = 'Demo Boss' } = {}) {
  const b = await chromium.launch({ headless: true, channel: 'chromium' });
  const c = await b.newContext({ viewport: { width, height } });
  await c.addInitScript(([view, name]) => { localStorage.setItem('agent-office.profile', JSON.stringify({ name, color: '#4f86f7', look: { skin: 2, hair: 1, style: 0 } })); localStorage.setItem('agent-office.settings', JSON.stringify({ muted: true, notify: false, view })); }, [view, name]);
  const state = { hold: false };
  await c.routeWebSocket(/\/ws/, ws => {
    const server = ws.connectToServer();
    server.onMessage(m => { if (state.hold && typeof m === 'string' && m.startsWith('{"t":"owl"')) return; ws.send(m); });
    ws.onMessage(m => server.send(m));
  });
  const p = await c.newPage();
  const errors = [];
  p.on('pageerror', e => { errors.push(e.message); console.log('ERR', e.message); });
  await p.goto(base + '/');
  await p.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'), null, { timeout: 60000 });
  await p.waitForTimeout(1500);
  // Screenshots by day: the sky's preview, as ⚙️ Settings shows one (the office's own clock is left alone).
  await p.evaluate(() => window.__office.sky.show({ hour: 11, weather: 'clear' }));
  await p.waitForTimeout(800);
  const cam = async (pos, look) => p.evaluate(([pos, look]) => { const o = window.__office; o.player.updateCamera = () => {}; o.camera.position.set(...pos); o.camera.lookAt(...look); }, [pos, look]);
  const freeCam = async () => p.evaluate(() => { const o = window.__office; delete o.player.updateCamera; });
  return { b, c, p, state, cam, freeCam, errors };
}

const [base, out, only = 'all'] = process.argv.slice(2);
if (!base || new URL(base).hostname !== '127.0.0.1' || new URL(base).port !== '4724' || !out) throw new Error('Use 127.0.0.1:4724 and an evidence directory');
await mkdir(out, { recursive: true });
const { b, p, state, cam, errors } = await open();
state.hold = true;
const owl = await p.evaluate(() => window.__office.store.owl);
if (!owl) throw new Error('No owl: start the office with AGENT_OFFICE_HERDR=1 and AGENT_OFFICE_OWL=1');
const show = (o) => p.evaluate(([v, o]) => window.__owl.show({ ...v, ...o }), [owl, o]);
await show({ waiting: false, trip: null });
// Full set of angles on the perch, with nobody in the loft.
await p.evaluate(() => { window.__office.player.pos.set(-6, 0, 6); });
await p.waitForTimeout(1200);
const shootOwl = async (name, dist, h, angle, lookUp = 0.3) => {
  const o = await p.evaluate(() => { const r = window.__owl.model.root; return { x: r.position.x, y: r.position.y, z: r.position.z, yaw: r.rotation.y }; });
  await cam([o.x + Math.sin(o.yaw + angle) * dist, o.y + h, o.z + Math.cos(o.yaw + angle) * dist], [o.x, o.y + lookUp, o.z]);
  await p.waitForTimeout(250);
  await p.screenshot({ path: `${out}/${name}.png` });
};
await p.evaluate(() => { window.__owl.model.wantLook = 0; window.__owl.model.nextBlink = 999; });
await shootOwl('形象-正面', 1.6, 0.25, 0);
await shootOwl('形象-侧面', 1.6, 0.25, Math.PI / 2);
await shootOwl('形象-背面', 1.6, 0.35, Math.PI);
await shootOwl('形象-俯视', 0.35, 1.35, 0.3, 0);
await shootOwl('形象-四分之三', 2.4, 0.9, 0.7);
// The boss comes up to the loft: it turns its head to them.
await p.evaluate(() => { const pl = window.__office.player; pl.pos.set(14.6, 3.02, 11.4); pl.camYaw = 2.6; });
await p.waitForTimeout(1500);
await cam([16.2, 5.2, 12.5], [12.6, 3.9, 10.3]);
await p.waitForTimeout(300);
await p.screenshot({ path: `${out}/老板在阁楼-转头.png` });
// Waiting for the boss: on the desk by the letter with the red dot.
await show({ waiting: true, trip: null });
await p.waitForTimeout(1500);
await cam([12.3, 4.7, 12.3], [13.3, 4.0, 10.5]);
await p.waitForTimeout(300);
await p.screenshot({ path: `${out}/等老板-老板桌前.png` });
// A click on the owl opens its staff card.
await p.evaluate(() => { window.__office.player.pos.set(-6, 0, 6); });
await show({ waiting: false, trip: null });
await p.waitForTimeout(1200);
await cam([10.6, 4.9, 8.4], [12.0, 4.2, 9.95]);
await p.waitForTimeout(400);
const xy = await p.evaluate(() => { const r = window.__owl.model.root; const v = r.position.clone(); v.y += 0.35; v.project(window.__office.camera); const c = document.querySelector('canvas').getBoundingClientRect(); return { x: c.left + (v.x + 1) / 2 * c.width, y: c.top + (1 - v.y) / 2 * c.height }; });
await p.mouse.click(xy.x, xy.y);
await p.waitForSelector('.staff-backdrop', { timeout: 8000 });
await p.waitForTimeout(2500);
await p.screenshot({ path: `${out}/点信鸮-员工卡片.png` });
console.log(JSON.stringify({ card: await p.evaluate(() => document.querySelector('.staff-backdrop')?.innerText.slice(0, 400)), errors }));

await p.keyboard.press('Escape');
await p.waitForSelector('.staff-backdrop', { state: 'detached', timeout: 5000 });



// The project floor with the most people (3D 办公室), and one of its employees.
const floor = await p.evaluate(() => window.__office.store.floors.filter(f => f.id.startsWith('herdr-project-')).sort((a, b) => b.workers - a.workers)[0]);
await p.evaluate(id => window.__office.switchFloor(id), floor.id);
await p.waitForFunction(id => window.__office.store.floor === id && window.__office.store.workers.size > 0, floor.id, { timeout: 20000 });
await p.waitForTimeout(2500);
// Someone sitting at a desk that is drawn here (the long table's seats, or the old desks).
const seated = () => [...window.__office.store.workers.values()].filter(w => w.deskId && window.__office.world().desks.get(w.deskId)?.laptopAnchor.parent);
const who = await p.evaluate(`(${seated})()[0]`).then(w => ({ id: w.id, deskId: w.deskId, name: w.name, topic: w.topic }));
const others = (await p.evaluate(`(${seated})().map(w => ({ id: w.id, deskId: w.deskId }))`)).filter(w => w.id !== who.id).slice(0, 2);
const desk = await p.evaluate(id => { const d = window.__office.world().desks.get(id); const v = d.laptopAnchor.getWorldPosition(d.laptopAnchor.position.clone()); return { x: v.x, y: v.y, z: v.z, rotY: d.def.rotY }; }, who.deskId);
console.log('floor', floor.name, 'worker', who, 'desk', desk);
const showTrip = (trip, waiting = false) => p.evaluate(([v, trip, waiting]) => window.__owl.show({ ...v, waiting, trip }), [owl, trip, waiting]);
const deskCam = async (dist = 2.6, h = 1.7, side = 0.9) => {
  const fx = Math.sin(desk.rotY), fz = Math.cos(desk.rotY);
  await cam([desk.x + fx * dist + fz * side, desk.y + h, desk.z + fz * dist - fx * side], [desk.x, desk.y + 0.25, desk.z]);
};
/** A camera on the owl: `dist` away, `h` up, `angle` round from the way it faces. */
const owlCam = (dist, h, angle = 0.6, lookUp = 0.3) => async () => {
  const o = await p.evaluate(() => { const r = window.__owl.model.root; return { x: r.position.x, y: r.position.y, z: r.position.z, yaw: r.rotation.y }; });
  await cam([o.x + Math.sin(o.yaw + angle) * dist, o.y + h, o.z + Math.cos(o.yaw + angle) * dist], [o.x, o.y + lookUp, o.z]);
};
const at = async (name, trip, secs, camFn) => {
  await showTrip({ ...trip, elapsed: secs * 1000 });
  await p.waitForTimeout(450);
  if (camFn) await camFn();
  await p.waitForTimeout(150);
  await p.screenshot({ path: `${out}/${name}.png` });
};
if (only === 'all' || only === 'deliver') {
  const trip = { id: 101, errand: 'deliver', stops: [{ floor: floor.id, workerId: who.id, deskId: who.deskId, task: '示例任务' }], ms: 13000, elapsed: 0 };
  await at('派活-0.6s-起飞', trip, 0.6, () => cam([16.6, 5.3, 12.5], [11.95, 4.3, 10]));
  for (const s of [2.0, 3.2, 4.2]) await at(`派活-${s}s-飞来`, trip, s, owlCam(3.0, 0.7, 1.0));
  for (const s of [4.9, 5.6, 6.6]) await at(`派活-${s}s-落桌放信`, trip, s, owlCam(1.9, 0.9, 0.5));
  await at('派活-8.0s-飞回', trip, 8.0, owlCam(3.2, 0.9, 2.2));
  await at('派活-12.6s-信留在桌上', trip, 12.6, () => deskCam(2.2, 1.4, -1.0));
}
if (only === 'all' || only === 'many') {
  const trip = { id: 102, errand: 'deliver', stops: [{ floor: floor.id, workerId: who.id, deskId: who.deskId }, ...others.map(o => ({ floor: floor.id, workerId: o.id, deskId: o.deskId })), { floor: 'herdr-all', workerId: 'x', deskId: 'desk-1' }], ms: 13000, elapsed: 0 };
  for (const s of [2.2, 3.6]) await at(`连续派活-${s}s`, trip, s, () => cam([desk.x + 1.5, 6.2, desk.z + 8.5], [desk.x + 1, 1.2, desk.z - 1]));
}
if (only === 'all' || only === 'review') {
  const trip = { id: 103, errand: 'review', stops: [{ floor: floor.id, workerId: who.id, deskId: who.deskId }], ms: 16000, elapsed: 0 };
  for (const s of [5.5, 8.0]) await at(`验收-${s}s-看屏幕`, trip, s, owlCam(1.7, 0.7, 1.1));
}
if (only === 'all' || only === 'merge') {
  const trip = { id: 104, errand: 'merge', stops: [{ floor: floor.id, workerId: who.id, deskId: who.deskId }], ms: 15000, elapsed: 0 };
  await p.evaluate(id => window.__fireworks.merge('示例合并', id), who.id);
  for (const s of [5.5, 7.0]) await at(`合并-${s}s-盘旋`, trip, s, () => cam([2.4, 3.4, -5.6], [1.9, 3.4, -10.6]));
}

assert.deepEqual(errors, []);
await b.close();
