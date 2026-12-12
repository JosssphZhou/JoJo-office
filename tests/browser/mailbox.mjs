// The letter slot on the dispatcher machine, end to end in a real browser, against the task's own office on
// 127.0.0.1:4749 (never the live one) and an isolated herdr session of its own (never the boss's):
//
//   herdr --session mailbox-test server                       # in the background
//   HERDR_SOCKET_PATH=~/.config/herdr/sessions/mailbox-test/herdr.sock \
//   AGENT_OFFICE_HERDR=1 AGENT_OFFICE_OWL=1 AGENT_OFFICE_MAILBOX=1 \
//   AGENT_OFFICE_DISPATCH_BOOK=<empty {} file> AGENT_OFFICE_TASK_ROOTS=<task folder> \
//     node --import tsx src/server/cli.ts --port 4749 --home <temp>
//   HERDR_SOCKET_PATH=… node tests/browser/mailbox.mjs http://127.0.0.1:4749 <evidence folder> <book> <task folder> [visitor URL]
//
// In the session: tab 主对话 holds w1:p1, reported as an unnamed claude and running `cat`, so a letter typed
// into it is echoed back; w2:p1 is the employee letter-fix. The walk: the machine idle; E at the letter box,
// the paper, a letter typed and posted with Enter (the server types 来自办公室：… into w1:p1 and presses
// Return); the owl down from the loft taking it out of the slot; no main conversation to tell apart (a second
// unnamed pane, the tab renamed): the letter is refused and nothing is typed; a task registered in the book:
// the reels stop and print a ticket that flies to letter-fix's desk. With a visitor URL, E at the box there.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';

const [base, out, book, roots, visitorBase] = process.argv.slice(2);
if (base !== 'http://127.0.0.1:4749' || !out || !book || !roots || !process.env.HERDR_SOCKET_PATH?.includes('mailbox-test')) throw new Error('Use 127.0.0.1:4749, the mailbox-test herdr session, an evidence folder, the book and the task folder');
await mkdir(out, { recursive: true });
const herdr = (...args) => execFileSync('herdr', args, { encoding: 'utf8' });
const paneText = (pane) => herdr('pane', 'read', pane, '--source', 'recent', '--lines', '30');
const log = [];
const note = (what, value) => { log.push({ what, value }); console.log(what, typeof value === 'string' ? value : JSON.stringify(value)); };

async function open(url) {
  const b = await chromium.launch({ headless: true, channel: 'chromium' });
  const c = await b.newContext({ viewport: { width: 1280, height: 820 }, deviceScaleFactor: 2 });
  await c.addInitScript(() => {
    localStorage.setItem('agent-office.profile', JSON.stringify({ name: 'Demo Boss', color: '#4f86f7', look: { skin: 2, hair: 1, style: 0 } }));
    localStorage.setItem('agent-office.settings', JSON.stringify({ muted: true, notify: false, view: 'third', language: 'zh-CN' }));
  });
  const p = await c.newPage();
  const errors = [];
  p.on('pageerror', (e) => { errors.push(e.message); console.log('ERR', e.message); });
  await p.goto(url + '/');
  await p.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'), null, { timeout: 90000 });
  await p.waitForTimeout(1500);
  await p.evaluate(() => window.__office.sky.show({ hour: 11, weather: 'clear' }));
  return { b, p, errors };
}
const frames = (p, n = 8) => p.evaluate((n) => new Promise((r) => { let i = 0; const f = () => (++i >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
const stand = async (p, x, z, yaw) => {
  await p.evaluate(({ x, z, yaw }) => { const o = window.__office; const pl = o.player; pl.stand(); pl.clearKeys(); pl.pos.set(x, 0, z); pl.vy = 0; pl.camYaw = yaw; pl.updateCamera(true); }, { x, z, yaw });
  await frames(p);
};
/** The camera held at `pos` looking at `look`, whatever the player does. */
const cam = (p, pos, look) => p.evaluate(([pos, look]) => { const o = window.__office; o.player.updateCamera = () => { o.camera.position.set(...pos); o.camera.lookAt(...look); }; o.player.updateCamera(); }, [pos, look]);
const freeCam = (p) => p.evaluate(() => { delete window.__office.player.updateCamera; });
const hint = (p) => p.evaluate(() => document.querySelector('#hint')?.textContent ?? '');

const { b, p, errors } = await open(base);
const shot = (name) => p.screenshot({ path: `${out}/${name}.png` });
assert.ok(await p.evaluate(() => window.__office.store.owl), 'the owl stands for the test session’s main conversation');

// The project floor, where letter-fix sits.
const floor = await p.evaluate(() => window.__office.store.floors.find((f) => f.id.startsWith('herdr-project-'))?.id);
await p.evaluate((id) => window.__office.switchFloor(id), floor);
await p.waitForFunction((id) => window.__office.store.floor === id && [...window.__office.store.workers.values()].some((w) => w.name === 'letter-fix'), floor, { timeout: 30000 });
await p.waitForTimeout(2500);
const M = await p.evaluate(() => { const g = window.__mailbox.box.group; const v = g.getWorldPosition(g.position.clone()); return { x: v.x, z: v.z }; });
note('letter box at', M);

// 1. Idle: the reels show a letter, the owl and a ticket, and the line asks for a letter.
// The angle of the boss's own screenshot (老板截图-现状.png): in front of the machine, a little to its right and above.
const C = await p.evaluate(() => { const g = window.__mailbox.box.group.parent; const v = g.getWorldPosition(g.position.clone()); return { x: v.x, z: v.z }; });
const bossAngle = () => cam(p, [C.x + 1.3, 2.1, C.z + 4.6], [C.x - 0.3, 1.75, C.z]);
await bossAngle();
await frames(p, 20);
await shot('0-空闲-和老板截图同角度');
await cam(p, [M.x + 0.8, 2.5, M.z + 7.5], [M.x + 0.7, 2.45, M.z]);
await frames(p, 20);
await shot('1-空闲');
await cam(p, [M.x + 0.5, 1.6, M.z + 2.6], [M.x + 0.55, 1.15, M.z]);
await frames(p, 12);
await shot('1b-空闲-机器和信箱');
await freeCam(p);

// 2. E at the letter box opens the paper; a letter typed into it.
await stand(p, M.x, M.z + 0.8, 0);
note('hint at the letter box', await hint(p));
assert.match(await hint(p), /投信口/);
await p.keyboard.press('KeyE');
await p.waitForSelector('.slot-letter');
await p.waitForFunction(() => document.activeElement?.classList.contains('slot-letter-text'));
assert.equal(await p.inputValue('.slot-letter-text'), '', 'the E that opened it is not in the letter');
const letter = '帮我把派活机的截图发给工程经理看看';
await p.keyboard.type(letter);
await p.waitForTimeout(300);
await shot('2-写信');

// 3. Enter posts it: the server types it into the test session's main conversation and presses Return.
const before = paneText('w1:p1');
await p.keyboard.press('Enter');
await p.waitForSelector('.slot-letter', { state: 'detached', timeout: 15000 });
const posted = await p.evaluate(() => [...document.querySelectorAll('.ui-toast')].map((t) => t.textContent).join(' | '));
note('toast', posted);
assert.match(posted, /信投进去了|信已投进去/);
await p.waitForTimeout(1500);
const after = paneText('w1:p1');
await writeFile(`${out}/测试窗格收到的内容.txt`, `投信前：\n${before}\n\n投信后：\n${after}\n`);
const lines = after.split('\n').filter((l) => l.includes(`来自办公室：${letter}`));
note('test pane lines with the letter', lines);
// `cat` echoes what was typed and then prints the line back once Return reaches it: two lines.
assert.ok(lines.length >= 2, 'typed in, and Return pressed');
// Out of the way of the camera, and the camera off to the box's open side.
await stand(p, M.x + 2.6, M.z + 3, 0);
await cam(p, [M.x - 1.5, 1.75, M.z + 1.9], [M.x + 0.05, 1.15, M.z]);
await frames(p, 8);
await shot('3a-信在投信口');
// The owl comes down from the loft and takes it out of the slot.
await p.waitForFunction(({ x, z }) => { const r = window.__owl.model.root; return r.visible && Math.hypot(r.position.x - x, r.position.z - z) < 0.3 && r.position.y < 1.4; }, M, { timeout: 20000 });
await p.waitForTimeout(900);
await shot('3-信鸮叼信');
note('owl carries the letter', await p.evaluate(() => window.__owl.model.beakLetter.visible));
await p.waitForTimeout(1600);
await cam(p, [M.x + 2.5, 2.6, M.z + 4], [M.x, 1.6, M.z]);
await frames(p, 4);
await shot('3b-信鸮叼着信飞回阁楼');
await freeCam(p);
await p.waitForFunction(() => !window.__office.store.owl?.trip, null, { timeout: 30000 });

// 4. Failure: no main conversation to be told apart. A second unnamed pane in the tab, and the tab no longer 主对话.
const split = JSON.parse(herdr('pane', 'split', 'w1:p1', '--direction', 'right', '--no-focus')).result.pane.pane_id;
herdr('pane', 'report-agent', '--source', 'mailbox-test', '--agent', 'claude', '--state', 'idle', split);
herdr('tab', 'rename', 'w1:t1', '测试');
await p.waitForFunction(() => !window.__office.store.owl, null, { timeout: 30000 });
const quiet = paneText('w1:p1');
await stand(p, M.x, M.z + 0.8, 0);
await p.keyboard.press('KeyE');
await p.waitForSelector('.slot-letter');
await p.waitForFunction(() => document.activeElement?.classList.contains('slot-letter-text'));
await p.keyboard.type('这封信不该发出去');
await p.keyboard.press('Enter');
await p.waitForSelector('.slot-letter-error:not(:empty)', { timeout: 10000 });
note('refused with', await p.textContent('.slot-letter-error'));
await shot('4-认不出主对话');
assert.ok(!paneText('w1:p1').includes('这封信不该发出去') && !paneText(split).includes('这封信不该发出去'), 'nothing typed into either pane');
assert.equal(paneText('w1:p1'), quiet);
await p.locator('.slot-letter .close').click();
await p.waitForSelector('.slot-letter', { state: 'detached' });
herdr('pane', 'close', split);
herdr('tab', 'rename', 'w1:t1', '主对话');
await p.waitForFunction(() => !!window.__office.store.owl, null, { timeout: 30000 });

// 5. A task registered for letter-fix: the reels turn, stop, and print a ticket that flies to its desk.
const dir = path.join(roots, '派活机改投信口');
await mkdir(dir, { recursive: true });
await writeFile(path.join(dir, '任务书.md'), '# 派活机改投信口\n');
const rows = JSON.parse(await readFile(book, 'utf8'));
rows['letter-fix'] = { name: 'letter-fix', pane_id: 'w2:p1', taskfile: path.join(dir, '任务书.md'), notify_target: 'w1:p1', registered_at: new Date().toISOString(), agent: 'codex' };
await writeFile(book, JSON.stringify(rows));
const deskAt = await p.evaluate(() => { const o = window.__office; const w = [...o.store.workers.values()].find((x) => x.name === 'letter-fix'); const d = o.world().desks.get(w.deskId); const v = d.laptopAnchor.getWorldPosition(d.laptopAnchor.position.clone()); return { x: v.x, y: v.y, z: v.z }; });
note('letter-fix desk', deskAt);
// From the side of the line between the machine and the desk, high enough to see the arc.
{
  const mid = { x: (M.x + deskAt.x) / 2, z: (M.z + deskAt.z) / 2 };
  const len = Math.hypot(deskAt.x - M.x, deskAt.z - M.z);
  // Past the desk, looking back at the machine: the ticket comes toward the camera.
  const away = { x: (deskAt.x - M.x) / len, z: (deskAt.z - M.z) / len };
  await stand(p, deskAt.x + away.z * 3, deskAt.z - away.x * 3, 0);
  await cam(p, [deskAt.x + away.x * 2.2, 3.3, deskAt.z + away.z * 2.2], [mid.x, 1.1, mid.z]);
}
await p.waitForFunction(() => window.__slot.tickets.count > 0, null, { timeout: 40000, polling: 50 });
await p.waitForTimeout(700);
await shot('5-转轮停下吐小票');
await bossAngle();
await frames(p, 6);
await shot('5a-转轮停下-和老板截图同角度');
await cam(p, [C.x + 0.15, 1.45, C.z + 1.15], [C.x, 1.32, C.z]);
await frames(p, 6);
await shot('5d-转轮停下-机器屏幕近看');
await p.waitForTimeout(1400);
const t = await p.evaluate(() => { const g = window.__office.scene.children.find((o) => o.isGroup && o.children[0]?.geometry?.parameters?.width === 0.4); return g ? { x: g.position.x, y: g.position.y, z: g.position.z } : null; });
note('ticket lies at', t);
await cam(p, [t.x + 0.9, t.y + 1.0, t.z + 1.1], [t.x, t.y, t.z]);
await frames(p, 8);
await shot('5b-小票落在员工桌上');
await cam(p, [M.x + 0.5, 1.75, M.z + 3.4], [M.x + 0.6, 1.55, M.z]);
await frames(p, 8);
await shot('5c-派活机停下后的屏幕');
note('page errors', errors);
await b.close();

// 6. The visitor office: E at the letter box only says a visitor can't dispatch work.
if (visitorBase) {
  const v = await open(visitorBase);
  const box = await v.p.evaluate(() => { const g = window.__mailbox.box.group; const w = g.getWorldPosition(g.position.clone()); return { x: w.x, z: w.z }; });
  await stand(v.p, box.x, box.z + 0.8, 0);
  note('visitor hint', await hint(v.p));
  await v.p.keyboard.press('KeyE');
  await v.p.waitForTimeout(400);
  const said = await v.p.evaluate(() => [...document.querySelectorAll('.ui-toast')].map((t) => t.textContent).join(' | '));
  note('visitor toast', said);
  assert.match(said, /访客不能派活/);
  assert.equal(await v.p.$('.slot-letter'), null, 'no paper for a visitor');
  await v.p.screenshot({ path: `${out}/6-访客模式.png` });
  await cam(v.p, [box.x + 0.5, 1.75, box.z + 3.4], [box.x + 0.6, 1.55, box.z]);
  await frames(v.p, 12);
  await v.p.screenshot({ path: `${out}/6b-访客模式-演示派活.png` });
  note('visitor page errors', v.errors);
  await v.b.close();
}
await writeFile(`${out}/记录.json`, JSON.stringify(log, null, 2));
