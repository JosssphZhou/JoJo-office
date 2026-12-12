// The space station map with the herdr source, in a real browser, against a test office (never the live
// one) that reads a herdr session of its own: the default map is still the office, the station is picked
// in Settings, the employees sit at its benches, a pane closed there is marched to the airlock and blown
// out, it stays adrift outside the windows, and switching back to the office brings everything back.
// The panes it closes are named on the command line and must be panes of that test session.
//
//   HERDR_SOCKET_PATH=<test session socket> node tests/browser/space-station.mjs http://127.0.0.1:4750 <evidence dir> <pane to eject> [pane to close on the office]
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const [base, out, ejectPane, officePane] = process.argv.slice(2);
if (!base || !out || !ejectPane || new URL(base).hostname !== '127.0.0.1' || new URL(base).port === '4610') throw new Error('Give a local test office (not 4610), an evidence folder and a test pane to close');
if (!process.env.HERDR_SOCKET_PATH?.includes('/sessions/')) throw new Error('HERDR_SOCKET_PATH must be a named test session, never the default one');
await mkdir(out, { recursive: true });

const b = await chromium.launch({ headless: true, channel: 'chromium' });
const c = await b.newContext({ viewport: { width: 1600, height: 1000 }, locale: 'zh-CN' });
await c.addInitScript(() => {
  localStorage.setItem('agent-office.profile', JSON.stringify({ name: '验收', color: '#4f86f7', look: { skin: 2, hair: 1, style: 0 } }));
  localStorage.setItem('agent-office.settings', JSON.stringify({ muted: true, notify: false, view: 'third' }));
});
const p = await c.newPage();
const errors = [];
p.on('pageerror', (e) => { errors.push(e.message); console.log('ERR', e.message); });
p.on('console', (m) => { if (m.type() === 'error') { errors.push(m.text()); console.log('CONSOLE', m.text()); } });
const log = [];
const note = (s) => { log.push(s); console.log(s); };
const shot = async (name) => { await p.screenshot({ path: `${out}/${name}.png` }); note(`截图 ${name}.png`); };
const cam = (pos, look) => p.evaluate(([pos, look]) => { const o = window.__office; o.player.updateCamera = () => {}; o.camera.position.set(...pos); o.camera.lookAt(...look); }, [pos, look]);
const freeCam = () => p.evaluate(() => { delete window.__office.player.updateCamera; });
const closePane = (pane) => execFileSync('herdr', ['pane', 'close', pane], { env: process.env, encoding: 'utf8' });
/** Who is on screen: the employees at their seats, and whether each of our own residents is showing. */
const census = () => p.evaluate(() => {
  const o = window.__office;
  const seen = (obj) => { if (!obj) return null; let v = true; for (let n = obj; n; n = n.parent) v &&= n.visible; return v; };
  return {
    map: o.store.map.pick,
    style: o.plan().style,
    workers: [...o.workerViews.entries()].map(([id, v]) => ({ id, name: o.store.workers.get(id)?.name, desk: v.deskId, shown: seen(v.model.root) })),
    dog: seen(o.dog?.root), cat: seen(o.cat?.root), office: seen(o.office?.group),
    prisoners: o.store.jail.prisoners.map((q) => q.name),
  };
});

/** Everyone has sat down: every employee's model is showing, and nobody is still walking in. */
const settled = (style) => p.waitForFunction((style) => {
  const o = window.__office;
  const seen = (obj) => { let v = true; for (let n = obj; n; n = n.parent) v &&= n.visible; return v; };
  return o.plan().style === style && o.arrivals.walkers.length === 0 && o.workerViews.size > 0 && [...o.workerViews.values()].every((v) => seen(v.model.root));
}, style, { timeout: 60000 });

await p.goto(base + '/');
await p.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading') && window.__office.store.floors.length, null, { timeout: 90000 });
const floor = await p.evaluate(() => [...window.__office.store.floors].sort((a, b) => b.workers - a.workers)[0].id);
await p.evaluate((f) => window.__office.net.send({ t: 'floor.go', floor: f }), floor);
await p.waitForFunction((f) => window.__office.store.floor === f && window.__office.workerViews.size > 0 && window.__office.arrivals.walkers.length === 0, floor, { timeout: 60000 });
await p.waitForTimeout(2000);
// Not the live office's map: a fresh test office is on the office until someone picks another.
const first = await census();
note(`打开时的地图：${first.map}（${first.style}），员工 ${first.workers.length} 位`);
if (first.map !== 'office') {
  // An office someone already switched: back to the office first, so the run starts where a fresh one does.
  await p.evaluate(() => window.__office.net.send({ t: 'map.set', map: 'office' }));
  await settled('office');
}
await cam([0, 6.2, 12.5], [0, 0.4, -6]);
await p.waitForTimeout(800);
await shot(first.map === 'office' ? '01-默认地图是办公室' : '01-办公室');
await freeCam();

// Settings → Map: the station, as a person picks it.
await p.evaluate(() => window.__office.net.send({ t: 'map.set', map: 'station' }));
await settled('station');
await p.waitForTimeout(1500);
const onStation = await census();
note(`太空站：${JSON.stringify(onStation)}`);
assert.ok(onStation.workers.length > 0 && onStation.workers.every((w) => w.shown), 'every employee is at a bench on the station');
await cam([0, 6.6, 27.5], [0, 0.6, -14]);
await p.waitForTimeout(800);
await shot('02-太空站全景');
await cam([-4, 4.2, 1], [8, 0.8, -6]);
await p.waitForTimeout(600);
await shot('03-太空站员工坐在长椅');

// Close one of the test session's panes: its employee is marched to the airlock and blown out.
const before = await p.evaluate(() => [...window.__office.workerViews.keys()]);
const target = onStation.workers.find((w) => w.name && w.name.length)?.id;
note(`关闭测试窗格 ${ejectPane}`);
closePane(ejectPane);
await p.waitForFunction((ids) => [...ids].some((id) => !window.__office.workerViews.has(id)), [...before], { timeout: 30000 });
const gone = await p.evaluate((ids) => ids.find((id) => !window.__office.workerViews.has(id)), [...before]);
note(`离开的员工 ${gone}，被留下的：${JSON.stringify((await census()).prisoners)}`);
// Follow it: behind it down the deck, then outside the hull at the airlock.
const walking = Date.now();
let frame = 0;
while (Date.now() - walking < 90000) {
  const s = await p.evaluate((id) => {
    const o = window.__office, list = o.sendoffs.list ?? [];
    const it = list.find((x) => x.id === id);
    if (!it) return null;
    const at = it.model.root.position;
    return { step: it.steps[it.i]?.do, state: it.state, eject: it.eject?.phase ?? null, at: [at.x, at.y, at.z] };
  }, gone);
  if (!s) break;
  if (s.eject === null && frame < 3 && s.state === 'walk') {
    await cam([s.at[0] - 4, s.at[1] + 3.2, s.at[2] - 4], s.at);
    await shot(`04-保安押着走向气闸-${++frame}`);
    await p.waitForTimeout(2500);
    continue;
  }
  if (s.eject) {
    // Outside the hull, a little aft of the airlock; once it's out, the camera keeps it in the middle.
    const out = s.at[0] > 16.5;
    await cam(out ? [s.at[0] + 6, s.at[1] + 2.5, s.at[2] + 9] : [25, 3.2, 21], out ? s.at : [15.5, 1.2, 13]);
    await shot(`05-气闸-${s.eject}-${++frame}`);
    await p.waitForTimeout(700);
    continue;
  }
  await p.waitForTimeout(300);
}
await freeCam();
assert.ok(frame > 0, 'saw the employee walk to the airlock');
// From inside, at the observation window aft of the airlock: it is out there now, with everyone before it.
await p.waitForTimeout(4000);
const drifters = await p.evaluate(() => [...(window.__office.adrift.out?.keys() ?? [])]);
note(`窗外漂着的员工：${JSON.stringify(drifters)}`);
assert.ok(drifters.includes(gone), 'the ejected employee is adrift outside');
await cam([11.5, 2.6, 19.5], [30, 1, 12]);
await p.waitForTimeout(800);
await shot('06-窗外漂着的员工');
await cam([22, 5, 30], [20, 1, 12]);
await p.waitForTimeout(500);
await shot('07-舱外看漂着的员工');
await freeCam();

// Back to the office: its desks, the dog, the cat and the rest come back, and nobody new is kept there.
await p.evaluate(() => window.__office.net.send({ t: 'map.set', map: 'office' }));
await settled('office');
await p.waitForTimeout(1500);
const back = await census();
note(`切回办公室：${JSON.stringify(back)}`);
assert.ok(back.workers.every((w) => w.shown), 'every employee is back at a desk');
await cam([0, 6.2, 12.5], [0, 0.4, -6]);
await p.waitForTimeout(800);
await shot('08-切回办公室');

// On the office a closed pane walks out with its box, as before (no airlock, no dungeon).
if (officePane) {
  const ids = await p.evaluate(() => [...window.__office.workerViews.keys()]);
  const jailed = back.prisoners.length;
  note(`办公室里关闭测试窗格 ${officePane}`);
  closePane(officePane);
  await p.waitForFunction((ids) => ids.some((id) => !window.__office.workerViews.has(id)), ids, { timeout: 30000 });
  const left = await p.evaluate((ids) => ids.find((id) => !window.__office.workerViews.has(id)), ids);
  await p.waitForTimeout(3500);
  const leaving = await p.evaluate(() => (window.__office.departures.leavers ?? []).length);
  const at = await p.evaluate(() => window.__office.departures.leavers?.[0]?.model.root.position.toArray());
  if (at) await cam([at[0] + 3, at[1] + 3, at[2] + 4], at);
  const after = await census();
  note(`办公室离开的员工 ${left}，走出去的人数 ${leaving}，被留下的人数 ${after.prisoners.length}（之前 ${jailed}）`);
  assert.equal(after.prisoners.length, jailed, 'nobody is kept when a pane closes on the office');
  await p.waitForTimeout(500);
  await shot('09-办公室里关窗格照旧抱箱子离开');
  await freeCam();
}

note(`页面报错：${errors.length ? errors.join(' | ') : '无'}`);
await writeFile(`${out}/浏览器验收记录.txt`, log.join('\n') + '\n');
await b.close();
assert.deepEqual(errors, [], 'no page errors');
