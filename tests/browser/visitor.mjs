// The visitor office (`agent-office visitor`), from the page: someone opens the address, picks a
// character, walks in, sees the demo employees at work and one with a hand up, rides the elevator to
// another floor, opens an employee's card, finds no arcade and looks into the meeting room. Then what a
// visitor must not be able to do: the desk keys open nothing, and a message that would start a worker is
// refused. Last, a phone: it gets the view from above, where a tap on an employee opens their card and
// the floor's name changes floors. It writes numbered screenshots and what it checked
// (visitor-steps.json) into the folder.
//   node tests/browser/visitor.mjs http://127.0.0.1:4720 /tmp/visitor-evidence
import { chromium, devices } from 'playwright-core';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
const [base, out] = process.argv.slice(2);
if (!base || !out || !['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('Give a local visitor office and a folder for the screenshots');
await mkdir(out, { recursive: true });
const health = await (await fetch(`${base}/api/health`)).json();
assert.equal(health.visitor, true, `${base} is not a visitor office`);
const browser = await chromium.launch({ headless: true, ...(process.env.OFFICE_BROWSER ? { executablePath: process.env.OFFICE_BROWSER } : { channel: 'chromium' }) });
const steps = [];
const errors = [];
const step = (what, data = {}) => {
  steps.push({ what, ...data });
  console.log(`✓ ${what}`, Object.keys(data).length ? JSON.stringify(data) : '');
};
const VIEW = { width: 1440, height: 900 };

try {
  // ---- The first screen, in a Chinese browser and an English one -----------------------------------
  const first = async (locale, file, tag, enter) => {
    const context = await browser.newContext({ locale, viewport: VIEW, deviceScaleFactor: 1 });
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(`${base}/`);
    await page.locator('.charsel').waitFor({ timeout: 60000 });
    await page.waitForTimeout(2500);
    assert.equal(await page.locator('.visitor-tag').innerText(), tag);
    assert.match(await page.locator('.charsel').innerText(), enter);
    await page.screenshot({ path: `${out}/${file}` });
    step(`first screen, ${locale}`, { file, tag });
    return { context, page };
  };
  const english = await first('en-US', '02-first-screen-en.png', 'Visitor mode\u2003demo data', /Enter the office/);
  await english.context.close();
  const { page } = await first('zh-CN', '01-首屏-中文.png', '访客模式\u2003演示数据', /进入办公室/);
  page.setDefaultTimeout(30000);
  const sent = [];
  // What the page's own connection sends (not the probe's, further down).
  page.on('websocket', (ws) =>
    !ws.url().includes('name=probe') &&
    ws.on('framesent', (f) => {
      try {
        const t = JSON.parse(f.payload).t;
        if (t !== 'move' && t !== 'ping') sent.push(t);
      } catch {
        // not the office's
      }
    }),
  );
  const shot = (file) => page.screenshot({ path: `${out}/${file}` });
  const office = (fn, arg) => page.evaluate(fn, arg);
  const hint = () => office(() => document.querySelector('#hint')?.innerText.replace(/\s*\n\s*/g, ' | ') ?? '');
  /** Stands the visitor `back` meters from the first thing of this kind, facing it (the walk there is not what is being checked). */
  const standAt = (kind, back = 1.2) =>
    office(
      ([kind, back]) => {
        const o = window.__office;
        const it = o.office.interactables.find((i) => i.kind === kind && !i.off && !i.deskId);
        if (!it) return null;
        const len = Math.hypot(it.x, it.z) || 1;
        const from = [it.x - (it.x / len) * back, it.z - (it.z / len) * back];
        o.player.pos.set(from[0], it.y ?? 0, from[1]);
        o.player.facing = Math.atan2(it.x - from[0], it.z - from[1]);
        o.player.camYaw = o.player.facing - Math.PI;
        return { x: it.x, z: it.z };
      },
      [kind, back],
    );

  // ---- In: a name, the door, and the lobby ---------------------------------------------------------
  await page.locator('.charsel input[type=text]').fill('来访的朋友');
  await page.locator('.charsel button', { hasText: '进入办公室' }).click();
  await page.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'), null, { timeout: 90000 });
  await page.waitForTimeout(2500);
  assert.equal(await page.locator('.visitor-guide').count(), 0, 'no card of how-to lines on the way in');
  await shot('03-进门.png');
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(2600);
  await page.keyboard.up('KeyW');
  await page.waitForTimeout(1200);
  const lobby = await office(() => {
    const o = window.__office;
    return { floor: o.store.floor, floors: o.store.floors.map((f) => ({ id: f.id, name: f.name, workers: f.workers, busy: f.busy, waiting: f.waiting })), workers: [...o.store.workers.values()].map((w) => ({ name: w.name, topic: w.topic, status: w.status, seat: w.deskId })) };
  });
  assert.equal(lobby.floor, 'herdr-all');
  assert.equal(lobby.floors.reduce((n, f) => n + f.workers, 0), 19, 'nineteen demo employees in the building');
  assert.ok(lobby.workers.length >= 3 && lobby.workers.every((w) => /^table-1-/.test(w.seat)), 'the lobby team sits at its long table');
  await shot('04-大厅.png');
  // A look round at the lobby's own team, at its long table (the script turns the camera; a visitor moves the mouse).
  await office(() => {
    const o = window.__office;
    const seat = [...o.world().desks.values()].find((d) => d.def?.id === 'table-1-s-0' || d.id === 'table-1-s-0');
    const to = seat?.def ? [seat.def.x, seat.def.z] : [-9, -3];
    o.player.facing = Math.atan2(to[0] - o.player.pos.x, to[1] - o.player.pos.z);
    o.player.camYaw = o.player.facing - Math.PI;
  });
  await page.waitForTimeout(1500);
  await shot('04b-大厅-员工在干活.png');
  step('walked into the lobby', lobby);

  // ---- The elevator, to a floor where someone has a hand up -----------------------------------------
  // Use the visible floor menu, without relying on an aim tick after teleporting the player.
  await page.locator('#project').click();
  await page.locator('.floor-menu .floor-item.add').click();
  await page.locator('.elevator').waitFor();
  await page.waitForTimeout(600);
  await shot('05-电梯-选择楼层.png');
  // The demo keeps about one hand up on every floor; wait for one on a project floor if there is none this second.
  const asking = await page.waitForFunction(() => window.__office.store.floors.find((f) => f.id.startsWith('herdr-project-') && f.waiting > 0)?.name, null, { timeout: 240000, polling: 1000 });
  const floorName = await asking.jsonValue();
  await page.locator('.elevator .floor-btn').filter({ hasText: floorName }).click();
  await page.waitForFunction((name) => window.__office.store.floors.find((f) => f.id === window.__office.store.floor)?.name === name, floorName);
  await page.waitForTimeout(5000);
  await page.locator('#scene').focus();
  const floor = await office(() => {
    const o = window.__office;
    return { floor: o.store.floor, plan: o.store.floorPlan, workers: [...o.store.workers.values()].map((w) => ({ id: w.id, name: w.name, topic: w.topic, status: w.status, acked: w.acked, seat: w.deskId })) };
  });
  assert.ok(floor.plan.table && !floor.plan.table.head, 'a project floor seats its team at a long table');
  assert.ok(floor.workers.some((w) => w.status === 'working'), 'someone is at work');
  step('rode the elevator', { to: floorName, workers: floor.workers });

  // N goes to whoever is waiting: the banner, the light over the desk and the hand are what a visitor sees.
  const handUp = await page.waitForFunction(() => [...window.__office.store.workers.values()].find((w) => w.status === 'needs_input')?.id, null, { timeout: 240000, polling: 1000 });
  const askerId = await handUp.jsonValue();
  // (It walks to the seat next to the people at work when its hand goes up: N again if it was still on its way.)
  for (let tries = 0; tries < 4; tries++) {
    await page.keyboard.press('KeyN');
    await page.waitForTimeout(2500);
    if (/需要回复/.test(await hint())) break;
  }
  assert.match(await hint(), /需要回复/, 'N puts the visitor at the desk of the employee whose hand is up');
  await shot('06-另一层-干活和举手.png');
  step('saw employees at work and one with a hand up', { asker: floor.workers.find((w) => w.id === askerId)?.name ?? askerId, hint: await hint() });

  // ---- An employee's card: to read, with nothing to type into ---------------------------------------
  // (The hand may come down, and the seat change, while the keys are tried: then it's back to whoever is waiting next.)
  let deskHint = '';
  let opened = false;
  for (let tries = 0; tries < 5 && !opened; tries++) {
    if (!/员工卡片/.test(await hint())) {
      await page.waitForFunction(() => [...window.__office.store.workers.values()].some((w) => w.status === 'needs_input'), null, { timeout: 240000, polling: 1000 });
      await page.keyboard.press('KeyN');
      await page.waitForTimeout(2500);
      continue;
    }
    deskHint = await hint();
    assert.doesNotMatch(deskHint, /终端|派发|标牌|回家/, 'the desk offers a visitor the card only');
    for (const key of ['KeyP', 'KeyX', 'KeyL', 'KeyB', 'KeyC', 'KeyF']) await page.keyboard.press(key);
    await page.waitForTimeout(500);
    assert.equal(await page.locator('[role=dialog]').count(), 0, 'the keys that start, change or type into something open nothing');
    await page.keyboard.press('KeyE');
    opened = await page.locator('.staff-card').waitFor({ timeout: 5000 }).then(() => true, () => false);
  }
  assert.ok(opened, 'E at an employee\'s desk opens the card');
  await page.waitForTimeout(3500);
  const card = await office(() => {
    const c = document.querySelector('.staff-card');
    // (The terminal's own hidden textarea is xterm's, and takes no keys here: see features/live-terminal/view.ts.)
    return { text: c.innerText.slice(0, 300).replace(/\s*\n\s*/g, ' | '), inputs: c.querySelectorAll('textarea:not(.xterm-helper-textarea), input:not([type=hidden])').length, footer: c.querySelectorAll('footer').length };
  });
  assert.equal(card.inputs, 0, 'the card has no box to reply in');
  assert.equal(card.footer, 0, 'and no way to the pane or a terminal to type in');
  assert.match(card.text, /演示画面/);
  await shot('07-员工卡片.png');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  assert.equal(await page.locator('.staff-card').count(), 0);
  step('opened an employee card', { hint: deskHint, card: card.text });

  // ---- No arcade: nothing of the kind on the floor to stand at ---------------------------------------
  assert.equal(await standAt('cabinet', 1.2), null, 'there is no arcade cabinet to use');
  step('found no arcade');

  // ---- The meeting room: the review at the table, its rounds and a file -----------------------------
  // The demo's reviews come one after another: wait for one to have this floor's table (its people sit there together).
  await page.waitForFunction(() => {
    const s = window.__meetingRoom?.state();
    return !!s?.on && !!s.tables[window.__office.store.floor];
  }, null, { timeout: 300000, polling: 1000 });
  // From a few steps back first, where the people at the table are in view; then up to the table.
  assert.ok(await standAt('meeting', 3.1));
  await page.waitForTimeout(4000);
  await shot('09-会议室-审查中的人坐在一起.png');
  assert.ok(await standAt('meeting', 1.6));
  await page.waitForFunction(() => /会议室/.test(document.querySelector('#hint')?.innerText ?? ''), null, { timeout: 15000 });
  const roomHint = await hint();
  await page.keyboard.press('KeyE');
  const roomWindow = page.locator('.room-window');
  await roomWindow.waitFor();
  await page.waitForTimeout(1200);
  await shot('10-会议室-窗口.png');
  const room = await office(() => {
    const s = window.__meetingRoom.state();
    return { meetings: s.meetings.length, tables: s.tables, first: s.meetings[0] && { title: s.meetings[0].title, phase: s.meetings[0].phase, round: s.meetings[0].round, seats: s.meetings[0].seats.map((x) => `${x.role}:${x.name}`) } };
  });
  const file = roomWindow.getByRole('button', { name: /任务书/ }).first();
  if (await file.count()) {
    await file.click();
    await page.waitForTimeout(1200);
    await page.locator('.room-doc').waitFor();
    assert.match(await page.locator('.room-doc').innerText(), /演示/, 'the file says it is the demo\'s');
    await shot('11-会议室-文件.png');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
  }
  await page.keyboard.press('Escape');
  await page.waitForTimeout(600);
  assert.equal(await page.locator('[role=dialog]').count(), 0, 'Esc closes the windows');
  step('looked into the meeting room', { hint: roomHint, ...room });

  // ---- What a visitor can't do: the page won't send it, and the office refuses it anyway -------------
  const before = sent.length;
  await office(() => window.__office.net.send({ t: 'worker.spawn', deskId: 'table-1-s-0', kind: 'shell' }));
  await page.locator('.ui-toast', { hasText: '访客模式下没有这项功能' }).waitFor({ timeout: 10000 });
  await page.waitForTimeout(400);
  await shot('12-失败路径-被拒绝的操作.png');
  assert.equal(sent.length, before, 'the page did not send it');
  // Past the page: a socket of its own, saying what the page never would. The office has no handler for any of it: nothing comes back, and nothing changes.
  const probe = await office(
    () =>
      new Promise((resolve) => {
        const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?name=probe`);
        const answers = [];
        let said = false;
        ws.onmessage = (e) => {
          const m = JSON.parse(e.data);
          if (m.t === 'welcome') {
            for (const msg of [{ t: 'worker.spawn', deskId: 'table-1-s-0', kind: 'shell' }, { t: 'live.input', workerId: 'demo-all-1', data: 'id\r' }, { t: 'desk.reply', workerId: 'demo-all-1', text: 'id' }, { t: 'term.input', workerId: 'demo-all-1', data: 'id\r' }]) ws.send(JSON.stringify(msg));
            said = true;
          } else if (said && ['worker.add', 'term.data', 'term.open', 'live.frame', 'desk.card', 'desk.replied', 'toast'].includes(m.t)) answers.push(m.t);
        };
        setTimeout(() => {
          const open = ws.readyState === WebSocket.OPEN;
          ws.close();
          resolve({ answers, open });
        }, 1500);
      }),
  );
  assert.deepEqual(probe, { answers: [], open: true }, 'the office answers none of it');
  const after = await office(() => ({ workers: window.__office.store.workers.size, toasts: [...document.querySelectorAll('.ui-toast')].map((t) => t.textContent) }));
  assert.equal(after.workers, floor.workers.length, 'nobody was hired');
  step('starting a shell, typing into a terminal and replying to an employee get nowhere', { page: after.toasts, office: probe });

  // Everything the page sent on the way, apart from the one above: only what a visitor may send.
  const REFUSED = ['worker.spawn', 'worker.prompt', 'worker.kill', 'term.input', 'live.input', 'live.image', 'desk.reply', 'desk.jump', 'desk.label', 'station.prompt', 'meeting.start', 'floor.add', 'map.set', 'theme.set', 'queue.add'];
  const tried = [...new Set(sent.filter((t) => REFUSED.includes(t)))];
  assert.deepEqual(tried, [], 'the page itself never tried any of these');
  assert.deepEqual(errors, [], 'no page errors');
  step('the page sent only what a visitor may send', { sent: [...new Set(sent)] });

  // ---- A phone: the view from above, a tap on an employee, the floor menu -----------------------------
  const phoneContext = await browser.newContext({ ...devices['iPhone 14'], locale: 'zh-CN' });
  const phone = await phoneContext.newPage();
  phone.setDefaultTimeout(30000);
  phone.on('pageerror', (e) => errors.push(`phone: ${e}`));
  await phone.goto(`${base}/`);
  await phone.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'), null, { timeout: 90000 });
  await phone.waitForTimeout(4000);
  assert.match(phone.url(), /[?&]overview\b/, 'a phone is sent to the view from above');
  assert.equal(await phone.locator('.visitor-guide').count(), 0, 'no card of how-to lines on a phone either');
  await phone.screenshot({ path: `${out}/13-手机-俯视.png` });
  const spot = await phone.evaluate(() => {
    const o = window.__office;
    const [id, v] = [...o.workerViews][0];
    o.camera.updateMatrixWorld();
    o.scene.updateMatrixWorld(true);
    const p = v.model.root.getWorldPosition(v.model.root.position.clone());
    p.y += 0.7;
    p.project(o.camera);
    return { id, x: ((p.x + 1) * innerWidth) / 2, y: ((1 - p.y) * innerHeight) / 2 };
  });
  await phone.touchscreen.tap(spot.x, spot.y);
  await phone.locator('.staff-card').waitFor();
  await phone.waitForTimeout(2500);
  assert.equal(await phone.locator('.staff-card footer').count(), 0, 'the card has no way to the pane on a phone either');
  await phone.screenshot({ path: `${out}/14-手机-员工卡片.png` });
  await phone.locator('.staff-card .close').tap();
  await phone.waitForTimeout(500);
  await phone.locator('#project').tap();
  await phone.waitForTimeout(800);
  await phone.screenshot({ path: `${out}/15-手机-换楼层.png` });
  assert.deepEqual(errors, [], 'no page errors on the phone');
  step('a phone gets the view from above: an employee\'s card, and the floor menu', { url: new URL(phone.url()).search, tapped: spot.id });
} finally {
  await writeFile(`${out}/visitor-steps.json`, JSON.stringify({ base, at: new Date().toISOString(), steps, errors }, null, 2));
  await browser.close();
}
console.log(`\n${steps.length} steps passed. Screenshots and visitor-steps.json are in ${out}`);
