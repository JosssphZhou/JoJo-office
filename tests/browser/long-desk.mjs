// Browser acceptance for the project floor's long table, against the simulated herdr office
// (tests/browser/fake-herdr-office.ts, port 4708): the roster file is the only thing this changes, the
// way herdr would, and the page is real. Usage:
//   node --import tsx tests/browser/fake-herdr-office.ts /tmp/roster.json 4708 &
//   node tests/browser/long-desk.mjs http://127.0.0.1:4708 /tmp/roster.json <evidence dir>
// Walks the path a person takes: open the floor, see six people at one table, see it grow to seventeen
// as the new ones walk in from the elevator, look at it from behind a chair, watch people change seats
// when what they are doing changes, and see it hold still when herdr stops answering.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';

const [base, rosterFile, out] = process.argv.slice(2);
if (!base || new URL(base).hostname !== '127.0.0.1' || new URL(base).port !== '4708' || !rosterFile || !out) throw new Error('Use 127.0.0.1:4708, a roster file and an evidence directory');
await mkdir(out, { recursive: true });

const roster = (rows) => writeFile(rosterFile, JSON.stringify(rows));
const person = (name, status, extra = {}) => ({ name, status, ...extra });
const manager = person('mgr-demo', 'working', { tab: '演示 工程经理' });
const team = (n, statuses) => Array.from({ length: n }, (_, i) => person(`a${String(i).padStart(2, '0')}`, statuses[i % statuses.length]));

const browser = await chromium.launch({ headless: true, channel: 'chromium' });
const errors = [], steps = [];
try {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  await roster([manager, ...team(5, ['working', 'working', 'blocked', 'idle', 'done'])]);
  await page.goto(`${base}/?overview`);
  await page.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'));
  const floor = await page.evaluate(() => window.__office.store.floors.find((f) => f.name === 'demo-project')?.id);
  assert.ok(floor, 'the demo project has a floor');
  await page.evaluate((id) => window.__office.net.send({ t: 'floor.go', floor: id }), floor);

  const settled = (n) => page.waitForFunction((n) => {
    const o = window.__office;
    return o.store.workers.size === n && o.workerViews.size === n && o.arrivals.walkers.length === 0 && [...o.workerViews].every(([id, v]) => v.model.root.parent === o.world().desks.get(v.deskId)?.seatAnchor);
  }, n, { timeout: 60000 });
  const seen = () => page.evaluate(() => {
    const o = window.__office;
    const desks = [...o.world().desks.values()];
    return {
      workers: [...o.store.workers.values()].map((w) => [w.name, w.status, w.deskId]),
      table: o.store.floorPlan.table,
      wing: o.store.floorPlan.wing,
      chairs: desks.filter((d) => d.def.table && d.group.visible).length,
      freeMarkers: desks.filter((d) => d.vacancy.visible).length,
      classicDesks: desks.filter((d) => /^desk-\d+$/.test(d.def.id) && d.group.visible).length,
      beanbags: desks.filter((d) => d.def.beanbag && d.group.visible).length,
    };
  });
  const shot = (name) => page.screenshot({ animations: 'disabled', path: `${out}/${name}.png` });

  // 1. Six people: one table, no gaps, no empty chairs, the manager at the head.
  await settled(6);
  await page.waitForTimeout(1200);
  let s = await seen();
  assert.deepEqual(s.table, { sides: 5, head: true });
  assert.equal(s.chairs, 6, 'a chair for each of the six and no more');
  assert.equal(s.freeMarkers, 0);
  assert.equal(s.classicDesks, 0, 'the old desks are put away');
  assert.equal(s.beanbags, 0);
  assert.equal(s.workers.find(([n]) => n === 'mgr-demo')[2], 'table-1-head');
  await shot('六人-俯视');
  steps.push({ step: '打开楼层，六个人坐一张桌子', ...s });

  // 2. Seventeen: the table grows, and the eleven new ones walk in from the elevator to their seats.
  await roster([manager, ...team(16, ['working', 'working', 'blocked', 'idle', 'done'])]);
  await page.waitForFunction(() => window.__office.arrivals.walkers.length > 0, null, { timeout: 20000 });
  steps.push({ step: '新员工从电梯走进来', walking: await page.evaluate(() => window.__office.arrivals.walkers.length) });
  await settled(17);
  await page.waitForTimeout(1200);
  s = await seen();
  assert.deepEqual(s.table, { sides: 16, head: true });
  assert.equal(s.chairs, 17);
  assert.equal(new Set(s.workers.map((w) => w[2])).size, 17);
  await shot('十七人-俯视');
  steps.push({ step: '十七个人，桌子加长', ...s });

  // 3. From behind a chair: a second browser tab in the walking view (the overview has its own camera).
  const walking = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  // A visitor who has already picked a character, so the walking view opens straight into the office.
  await walking.addInitScript(() => localStorage.setItem('agent-office.profile', JSON.stringify({ name: '长桌验收', color: '#4f86f7', look: { skin: 2, hair: 1, style: 0 } })));
  const walker = await walking.newPage();
  walker.on('pageerror', (e) => errors.push(String(e)));
  const sent = [];
  walker.on('websocket', (ws) => ws.on('framesent', (e) => { try { sent.push(JSON.parse(e.payload)); } catch { /* binary */ } }));
  await walker.goto(base);
  await walker.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'));
  await walker.evaluate((id) => window.__office.net.send({ t: 'floor.go', floor: id }), floor);
  await walker.waitForFunction((id) => { const o = window.__office; return o.store.floor === id && o.workerViews.size === 17 && o.arrivals.walkers.length === 0; }, floor, { timeout: 60000 });
  await walker.keyboard.press('Escape');
  await walker.evaluate(() => {
    const p = window.__office.player;
    p.setView('third');
    p.pos.set(-7, 0, 2.4);
    p.camYaw = 0.2;
  });
  await walker.waitForTimeout(1500);
  await walker.screenshot({ animations: 'disabled', path: `${out}/第三人称近景.png` });
  steps.push('在桌边用第三人称看：截图第三人称近景');

  // 3b. What worked at a desk still works at the table: E opens that person's terminal, Esc puts you
  // back in the office, and clicking a person opens their staff card.
  const target = await walker.evaluate(() => {
    const o = window.__office;
    const w = [...o.store.workers.values()].find((w) => w.name === 'a02');
    const d = o.plan().byId.get(w.deskId);
    o.player.pos.set(d.x + Math.sin(d.rotY) * 2.4, 0, d.z + Math.cos(d.rotY) * 2.4);
    o.player.camYaw = d.rotY;
    o.player.lookPitch = -0.2;
    o.player.camDist = 4;
    o.player.camPitch = 0.35;
    return { id: w.id, seat: w.deskId };
  });
  await walker.waitForTimeout(900);
  await walker.keyboard.press('e');
  await walker.locator('.live-terminal').waitFor();
  assert.ok(sent.some((m) => m.t === 'live.open' && m.workerId === target.id), `E at ${target.seat} asks for that person's terminal`);
  await walker.screenshot({ animations: 'disabled', path: `${out}/按E打开终端.png` });
  await walker.keyboard.press('Escape');
  await walker.waitForFunction(() => !document.querySelector('.modal') && window.__office.player.enabled);
  steps.push({ step: '站在座位后按 E 打开终端，Esc 回到办公室', seat: target.seat });
  // The office finds its target again on the next frame after a window closes.
  await walker.waitForTimeout(600);
  const click = await walker.evaluate((id) => {
    const o = window.__office, v = o.workerViews.get(id);
    o.camera.updateMatrixWorld();
    o.scene.updateMatrixWorld(true);
    const p = v.model.root.getWorldPosition(v.model.root.position.clone());
    p.y += 0.5;
    p.project(o.camera);
    return { x: ((p.x + 1) * innerWidth) / 2, y: ((1 - p.y) * innerHeight) / 2 };
  }, target.id);
  await walker.mouse.click(click.x, click.y);
  await walker.locator('.staff-card').waitFor();
  assert.match(await walker.locator('.staff-card').innerText(), /a02/);
  await walker.screenshot({ animations: 'disabled', path: `${out}/员工卡片.png` });
  steps.push('点击桌边的员工，打开员工卡片');
  await walker.close();

  // 4. People change what they are doing: the ones now out of their stretch walk over, nobody jumps.
  const before = new Map((await seen()).workers.map(([n, st, d]) => [n, d]));
  const changed = ['a00', 'a01', 'a02'];
  const rows = [manager, ...team(16, ['working', 'working', 'blocked', 'idle', 'done'])].map((r) => (changed.includes(r.name) ? { ...r, status: r.status === 'working' ? 'idle' : 'working' } : r));
  /** Watches every person for as long as anyone walks: the fastest any of them moved (m/s). A walk is 2.8 m/s (a busy machine batches frames: up to about 5); a jump to another seat is one frame, 30 m/s and more. */
  const trackWalk = () => page.evaluate(() => new Promise((resolve) => {
    const o = window.__office, last = new Map(), worst = { speed: 0, name: '', walkers: 0, frames: 0 };
    const t = setInterval(() => {
      const w = o.arrivals.walkers, now = performance.now();
      worst.walkers = Math.max(worst.walkers, w.length);
      for (const [id, v] of o.workerViews) {
        const p = v.model.root.getWorldPosition(v.model.root.position.clone());
        const was = last.get(id);
        if (was) { const speed = (Math.hypot(p.x - was.p.x, p.z - was.p.z) * 1000) / (now - was.at); if (speed > worst.speed) { worst.speed = speed; worst.name = id; } }
        last.set(id, { p, at: now });
      }
      worst.frames++;
      if (worst.frames > 15 && worst.walkers > 0 && w.length === 0) { clearInterval(t); resolve(worst); }
    }, 100);
  }));
  const track = trackWalk();
  await roster(rows);
  await page.waitForFunction(() => window.__office.arrivals.walkers.length > 0, null, { timeout: 20000 });
  await page.waitForTimeout(700);
  await shot('换座-走动中');
  const walk = await track;
  await settled(17);
  const after = new Map((await seen()).workers.map(([n, st, d]) => [n, d]));
  const moved = [...before].filter(([n, d]) => after.get(n) !== d).map(([n]) => n);
  assert.ok(moved.length > 0 && moved.length <= 8, `a few people changed seats: ${moved}`);
  assert.ok(changed.every((n) => moved.includes(n)), 'the ones whose work changed moved');
  assert.ok(walk.speed < 15, `nobody jumped between seats: ${walk.name} moved at ${walk.speed.toFixed(1)} m/s`);
  await shot('换座-坐定后');
  steps.push({ step: '三个人的状态变了，他们走去新座位', moved, walkers: walk.walkers, fastestMetersPerSecond: Number(walk.speed.toFixed(2)) });

  // 4b. Someone who has just arrived turns to work while still walking in: they carry on from where they are.
  const arriving = [manager, ...team(16, ['working', 'working', 'blocked', 'idle', 'done']), person('late', 'idle')];
  const lateTrack = trackWalk();
  await roster(arriving);
  await page.waitForFunction(() => window.__office.arrivals.walkers.length > 0, null, { timeout: 20000 });
  await roster(arriving.map((r) => (r.name === 'late' ? { ...r, status: 'working' } : r)));
  await settled(18);
  const lateWalk = await lateTrack;
  assert.ok(lateWalk.speed < 15, `nobody jumped: ${lateWalk.name} moved at ${lateWalk.speed.toFixed(1)} m/s`);
  const lateSeat = (await seen()).workers.find(([n]) => n === 'late');
  assert.equal(lateSeat[1], 'working');
  steps.push({ step: '新员工走进来的路上变成「在干活」，从原地接着走到新座位', seat: lateSeat[2], fastestMetersPerSecond: Number(lateWalk.speed.toFixed(2)) });
  await roster(arriving.filter((r) => r.name !== 'late'));
  await settled(17);

  // 5. Nothing changed: nobody moves.
  const quiet = new Map((await seen()).workers.map(([n, st, d]) => [n, d]));
  await page.waitForTimeout(2500);
  const still = new Map((await seen()).workers.map(([n, st, d]) => [n, d]));
  assert.deepEqual([...still], [...quiet], 'a quiet poll leaves everyone where they are');
  steps.push('没有变化时两次轮询座位不变');

  // 6. Failure: herdr stops answering. The table and everyone at it stays as the last good picture.
  const held = await seen();
  await writeFile(rosterFile, 'not a roster');
  await page.waitForFunction(() => [...document.querySelectorAll('.toast')].some((e) => /暂时不可用/.test(e.textContent)), null, { timeout: 15000 });
  await page.waitForTimeout(1500);
  const down = await seen();
  assert.deepEqual(down.workers, held.workers);
  assert.deepEqual(down.table, held.table);
  await shot('失败路径-herdr不可用');
  steps.push('herdr 读不到时保留最后一次的桌子和座位，并提示');
  assert.deepEqual(errors, []);
  await writeFile(`${out}/浏览器验收.json`, JSON.stringify({ source: 'simulated herdr (tests/browser/fake-herdr-office.ts)', capturedAt: new Date().toISOString(), steps, errors }, null, 2));
  console.log(JSON.stringify({ result: 'passed', steps: steps.length }));
} finally {
  await browser.close();
}
