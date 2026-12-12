// What a visitor may not do, from the page, against real local offices (never the live one, never a
// herdr pane): Security and the sign at the foot of the stairs; a visitor walking up to them is
// stopped, and one who gets past is put back by the server; a visitor who presses E at an employee's
// computer is walked to the elevator by a guard and arrives in the lobby, which a second browser on the
// floor sees too; and in an office with a boss, the boss's switch in the people list lets a visitor
// look at a terminal, read only. Numbered screenshots and what was checked (visitor-rules-steps.json)
// go into the folder.
//   node --import tsx tests/browser/visitor-rules.mjs <evidence folder>
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { startServer } from '../../src/server/server.ts';
import { sourceConfig } from '../../src/server/herdr/mode.ts';
import { startVisitorServer } from '../../src/server/visitor/server.ts';
import { ELEVATOR_CAR, STAIRS } from '../../src/shared/layout.ts';
import { NO_FEATURES } from '../../src/shared/features.ts';

const [out] = process.argv.slice(2);
// Nothing here may reach a real herdr: the office below is given a simulated one.
for (const k of Object.keys(process.env)) if (k.startsWith('HERDR_') || k.startsWith('AGENT_OFFICE_') || k === 'LINEAR_API_KEY') delete process.env[k];
// And the herdr command itself answers nothing (a stub first on the PATH), whatever the office asks it.
const stubBin = await mkdtemp(path.join(os.tmpdir(), 'visitor-rules-bin-'));
await writeFile(path.join(stubBin, 'herdr'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
process.env.PATH = `${stubBin}:${process.env.PATH}`;
/** `ONLY=grant` runs only the office with a boss (the switch), `ONLY=visitor` only the visitor office. */
const ONLY = process.env.ONLY;
assert.ok(out, 'give an evidence folder');
await mkdir(out, { recursive: true });
const home = await mkdtemp(path.join(os.tmpdir(), 'visitor-rules-'));
const VISITOR_PORT = 4865;
const OFFICE_PORT = 4866;
const LAN_VISITOR_PORT = 4867;
const servers = [];
const browsers = [];
const steps = [];
const errors = [];
const paneActions = [];
const step = (what, data = {}) => {
  steps.push({ what, ...data });
  console.log(`✓ ${what}`, Object.keys(data).length ? JSON.stringify(data) : '');
};

/** A browser at 2× (Chromium's own scale factor, not an emulated one), in Chinese, with a character already picked. */
async function open(base, name, { signIn } = {}) {
  const browser = await chromium.launch({ headless: true, channel: 'chromium', args: ['--force-device-scale-factor=2', '--window-size=1280,887'] });
  browsers.push(browser);
  const context = await browser.newContext({ viewport: null, locale: 'zh-CN' });
  // Unrelated whiteboards must not discover the machine's Linear credentials or contact Linear.
  await context.route('**/linear/board**', (route) => route.abort());
  await context.addInitScript((name) => {
    localStorage.setItem('agent-office.profile', JSON.stringify({ name, color: '#4f86f7', look: { skin: 2, hair: 1, style: 0 } }));
    localStorage.setItem('agent-office.language', 'zh-CN');
    localStorage.setItem('agent-office.settings', JSON.stringify({ muted: true, notify: false, view: 'third', needsYouSound: 'off' }));
    localStorage.setItem('agent-office.visitor-guide', '1');
    // Every notice that shows, kept: they fade after a few seconds.
    window.__toasts = [];
    new MutationObserver((list) => {
      for (const m of list) for (const n of m.addedNodes) if (n.classList?.contains('ui-toast')) window.__toasts.push(n.textContent.trim());
    }).observe(document, { childList: true, subtree: true });
  }, name);
  if (signIn) {
    const key = signIn.split('key=')[1];
    const r = await context.request.post(`${base}/api/link`, { headers: { origin: base, 'content-type': 'application/json' }, data: { key } });
    assert.equal(r.status(), 200, 'signed in with the office\'s one-use link');
  }
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  page.received = [];
  page.sent = [];
  page.on('websocket', (ws) => {
    ws.on('framesent', (f) => { try { page.sent.push(JSON.parse(f.payload)); } catch {} });
    ws.on('framereceived', (f) => {
      try {
        const m = JSON.parse(f.payload);
        if (['guard.escort', 'visitor.blocked', 'floor.enter'].includes(m.t)) page.received.push({ t: m.t, phase: m.phase, visitor: m.visitor, at: m.at });
      } catch {
        // not the office's
      }
    });
  });
  await page.goto(base);
  await page.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading') && window.__office.store.floor, null, { timeout: 90000 });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(1500);
  return page;
}

/** Stands `page`'s player at (x, z) facing (fx, fz), the camera behind (or `yaw` round from behind), and lets a few frames draw. */
async function stand(page, { x, z, fx, fz, yaw = 0, dist = 6, pitch = 0.35 }) {
  await page.evaluate(
    ({ x, z, fx, fz, yaw, dist, pitch }) => {
      const p = window.__office.player;
      if (p.seat) p.stand();
      p.clearKeys();
      p.pos.set(x, 0, z);
      p.vy = 0;
      p.facing = Math.atan2(fx - x, fz - z);
      p.camYaw = p.facing - Math.PI + yaw;
      p.camDist = dist;
      p.camPitch = pitch;
      p.updateCamera(true);
    },
    { x, z, fx, fz, yaw, dist, pitch },
  );
  await page.waitForTimeout(900);
}
const where = (page) => page.evaluate(() => ({ x: window.__office.player.pos.x, y: window.__office.player.pos.y, z: window.__office.player.pos.z }));
const shot = (page, file) => page.screenshot({ path: path.join(out, file) });
const hint = (page) => page.evaluate(() => document.querySelector('#hint')?.innerText.replace(/\s*\n\s*/g, ' | ') ?? '');

/** Stands in front of an employee's computer (one with someone at it), facing it, until the hint offers the card. */
async function atDesk(page) {
  for (let tries = 0; tries < 6; tries++) {
    const ok = await page.evaluate((tries) => {
      const o = window.__office;
      const seats = [...o.store.workers.values()].map((w) => w.deskId).filter(Boolean);
      const desks = o.office.interactables.filter((i) => i.kind === 'desk' && seats.includes(i.deskId));
      const it = desks[tries % Math.max(1, desks.length)];
      if (!it) return false;
      const desk = o.world().desks.get(it.deskId);
      const at = desk?.def ?? it;
      // Out from the desk on the side its chair is, facing the screen.
      const ax = it.x - at.x, az = it.z - at.z;
      const len = Math.hypot(ax, az) || 1;
      const x = it.x + (ax / len) * 0.4, z = it.z + (az / len) * 0.4;
      const p = o.player;
      p.pos.set(x, 0, z);
      p.facing = Math.atan2(at.x - x, at.z - z);
      p.camYaw = p.facing - Math.PI;
      return true;
    }, tries);
    if (!ok) break;
    await page.waitForTimeout(900);
    const said = await hint(page);
    if (process.env.DEBUG_DESKS) console.log('hint at desk', tries, said, await where(page));
    if (/员工卡片|终端/.test(said)) return true;
  }
  return false;
}

/** Everything a pane-less herdr office needs: two employees at work, each pane showing the same simulated screen. */
function fakeHerdr(repo) {
  const SCREEN = { cols: 100, rows: 30 };
  const screen = () => `\x1b[H\x1b[2J\x1b[1;36m模拟窗格\x1b[0m\r\n${Array.from({ length: 26 }, (_, i) => `\x1b[3${(i % 7) + 1}mLINE ${String(i + 1).padStart(3, '0')} 终端里的一行字\x1b[0m`).join('\r\n')}\r\n\x1b[1;32m❯\x1b[0m echo sample`;
  const rows = [
    { name: '阿岩', status: 'working' },
    { name: '小满', status: 'working' },
  ];
  return {
    namer: null,
    act: async (args) => { paneActions.push(args); return { ok: false, out: 'fixture refuses actions' }; },
    pollMs: 500,
    size: async () => SCREEN,
    observe: (_pane, frame) => {
      const timer = setTimeout(() => frame({ ...SCREEN, full: true, data: screen() }), 100);
      return () => clearTimeout(timer);
    },
    projectsFile: path.join(repo, 'none.toml'),
    eventsFile: path.join(repo, 'none'),
    run: async (args) => {
      if (args[0] === 'agent') return JSON.stringify({ result: { agents: rows.map((r, i) => ({ pane_id: `w1:p${i}`, workspace_id: 'w1', tab_id: `w1:t${i}`, name: r.name, agent: 'claude', agent_status: r.status, cwd: repo, terminal_title_stripped: `任务 ${r.name}` })) } });
      if (args[0] === 'workspace') return JSON.stringify({ result: { workspaces: [{ workspace_id: 'w1', label: '演示' }] } });
      if (args[0] === 'tab') return JSON.stringify({ result: { tabs: rows.map((r, i) => ({ tab_id: `w1:t${i}`, workspace_id: 'w1', label: r.name })) } });
      return 'simulated pane output';
    },
  };
}

try {
  if (ONLY !== 'grant') await visitorOffice();
  if (ONLY !== 'visitor') await bossOffice();
  assert.deepEqual(errors, [], 'no page errors');
} finally {
  await writeFile(path.join(out, 'visitor-rules-steps.json'), JSON.stringify({ steps, errors }, null, 2));
  for (const b of browsers) await b.close().catch(() => {});
  for (const s of servers) await (s.shutdown?.() ?? s.close?.())?.catch?.(() => {});
  await rm(home, { recursive: true, force: true });
  await rm(stubBin, { recursive: true, force: true });
}
process.exit(0);

async function visitorOffice() {
  // ---- The visitor office: two visitors on the same project floor ------------------------------------
  const visitorServer = await startVisitorServer({ port: VISITOR_PORT, stateDir: path.join(home, 'visitor') });
  servers.push(visitorServer);
  const base = `http://127.0.0.1:${VISITOR_PORT}`;
  const A = await open(base, '来访的小周');
  const B = await open(base, '旁观的小林');
  const floor = await A.evaluate(() => window.__office.store.floors.find((f) => f.id.startsWith('herdr-project-'))?.id);
  assert.ok(floor, 'a project floor to start on');
  for (const p of [A, B]) {
    await p.evaluate((id) => window.__office.switchFloor(id), floor);
    await p.waitForFunction((id) => window.__office.store.floor === id, floor);
  }
  await A.waitForTimeout(2500);
  const aId = await A.evaluate(() => window.__office.store.you);

  // ---- The foot of the stairs: the guard and the sign ------------------------------------------------
  await stand(A, { x: -1.6, z: 9.2, fx: 3, fz: 12.1, dist: 5.5, pitch: 0.3 });
  await shot(A, '01-楼梯口保安和访客止步.png');
  const guard = await A.evaluate(() => {
    const g = window.__office.office.stairGuard;
    return { x: g.person.root.position.x, z: g.person.root.position.z, away: g.away };
  });
  assert.ok(Math.abs(guard.x - (STAIRS.fromX - 1.35)) < 0.05 && !guard.away, 'the guard is on watch at the foot of the stairs');
  step('Security and the sign at the foot of the stairs', guard);

  // ---- Walking up to it: stopped at the bottom step --------------------------------------------------
  // Up the open side of the bottom step, by the rail (the guard and the sign stand by the wall).
  await stand(A, { x: 0.6, z: 11.7, fx: 5, fz: 11.7 });
  await A.keyboard.down('KeyW');
  await A.waitForTimeout(1800);
  await A.keyboard.up('KeyW');
  const stopped = await where(A);
  assert.ok(stopped.x > STAIRS.fromX - 0.5 && stopped.x < STAIRS.fromX && stopped.y < 0.3, `stopped at the foot of the stairs (at x ${stopped.x.toFixed(2)}, y ${stopped.y.toFixed(2)})`);
  // The camera round to the side, to see the guard turned to the visitor.
  await A.evaluate(() => {
    const p = window.__office.player;
    p.camYaw += 1.2;
    p.camDist = 4.5;
  });
  await A.waitForTimeout(400);
  await shot(A, '02-访客走到楼梯口被挡.png');
  step('a visitor walking up the stairs is stopped at the bottom step', { at: stopped });

  // ---- Past it anyway (a page that skips the barrier): the server puts them back ---------------------
  A.received.length = 0;
  await A.evaluate(() => {
    const p = window.__office.player;
    p.pos.set(7.2, 2.2, 12.1);
    p.vy = 0;
  });
  await A.waitForFunction(() => window.__office.player.pos.x < 3, null, { timeout: 5000 });
  await A.waitForTimeout(600);
  const back = await where(A);
  const blocked = A.received.find((m) => m.t === 'visitor.blocked');
  assert.ok(blocked, 'the server sent visitor.blocked');
  assert.ok(back.x < STAIRS.fromX && Math.abs(back.y) < 0.2, 'put back outside the stairs, on the floor');
  assert.ok(await A.evaluate(() => window.__office.player.fits(window.__office.player.pos.x, window.__office.player.pos.z, window.__office.player.pos.y)), 'with room to stand: not inside the guard or the sign');
  // The camera round to look at the stairs they were put back from (as in the shot before).
  await A.evaluate(() => {
    const p = window.__office.player;
    p.camYaw = Math.atan2(5 - p.pos.x, 12.1 - p.pos.z) - Math.PI + 1.2;
    p.camDist = 4.5;
  });
  await A.waitForTimeout(400);
  await shot(A, '03-越过挡板被服务端放回楼梯口.png');
  step('a visitor past the barrier is put back by the server', { blocked, at: back });

  // ---- E at an employee's computer: walked to the elevator, seen by the other visitor -----------------
  A.received.length = 0;
  B.received.length = 0;
  // The other visitor watches from across the floor, looking towards the elevator.
  await stand(B, { x: 8, z: 3, fx: 1, fz: -9, yaw: 0.6, dist: 7, pitch: 0.5 });
  assert.ok(await atDesk(A), 'in front of an employee\'s computer');
  const deskHint = await hint(A);
  // Only looking at the employees and their laptops brings nobody.
  await A.waitForTimeout(1500);
  assert.deepEqual([...A.received, ...B.received].filter((m) => m.t === 'guard.escort'), [], 'looking at the desks is not asking for a terminal');
  const autoWatch = A.sent.filter((m) => m.t === 'live.watch' && m.workerIds?.length).length;
  assert.equal(autoWatch, 0, 'the unauthorized visitor page never automatically subscribes to terminals');
  step('unauthorized demo visitor sends no automatic live.watch', { requests: autoWatch });
  const start = await where(A);
  await A.keyboard.press('KeyE');
  await A.waitForFunction(() => window.__office.player.rig !== null, null, { timeout: 5000 });
  const frames = [];
  for (let i = 0; i < 16; i++) {
    if (i === 2) await A.keyboard.down('KeyS');
    const s = await A.evaluate(() => ({ enabled: window.__office.player.enabled, shield: !!document.querySelector('.escort-shield'), card: !!document.querySelector('.staff-card'), x: +window.__office.player.pos.x.toFixed(2), z: +window.__office.player.pos.z.toFixed(2), floor: window.__office.store.floor }));
    frames.push(s);
    if (s.floor !== floor) break;
    await shot(A, `04-押送-${String(i + 1).padStart(2, '0')}.png`);
    await shot(B, `05-另一个访客看到-${String(i + 1).padStart(2, '0')}.png`);
    await A.waitForTimeout(150);
  }
  await A.keyboard.up('KeyS');
  const held = frames.filter((f) => f.floor === floor);
  assert.ok(held.length >= 4 && held.every((f) => !f.enabled && f.shield), 'the visitor can do nothing while walked out (S held down meanwhile)');
  assert.ok(held.every((f) => !f.card), 'and the card never opened');
  const lastHeld = held[held.length - 1];
  assert.ok(Math.hypot(lastHeld.x - start.x, lastHeld.z - start.z) > 2, 'walked away from the desk');
  await A.waitForFunction(() => window.__office.store.floor === 'herdr-all', null, { timeout: 15000 });
  await A.waitForTimeout(2200);
  const arrived = await A.evaluate(() => ({ floor: window.__office.store.floor, enabled: window.__office.player.enabled, rig: window.__office.player.rig !== null, up: window.__office.net.up, x: window.__office.player.pos.x, z: window.__office.player.pos.z, toasts: window.__toasts }));
  assert.equal(arrived.floor, 'herdr-all', 'in the lobby');
  assert.ok(arrived.x > ELEVATOR_CAR.minX - 0.5 && arrived.x < ELEVATOR_CAR.maxX + 0.5 && arrived.z < ELEVATOR_CAR.maxZ + 1.5, 'at the lobby\'s elevator');
  assert.ok(arrived.up && arrived.enabled && !arrived.rig, 'still connected, and back in control');
  assert.ok(arrived.toasts.some((t) => t.includes('保安请你去大厅')), 'told: 保安请你去大厅');
  await shot(A, '06-到了大厅电梯口.png');
  const seenByB = B.received.filter((m) => m.t === 'guard.escort' && m.visitor === aId).map((m) => m.phase);
  assert.deepEqual(seenByB, ['start', 'done'], 'the other visitor on the floor was told of the same escort');
  const aOnB = await B.evaluate((id) => window.__office.store.peers.get(id)?.floor, aId);
  assert.equal(aOnB, 'herdr-all', 'and sees them gone down to the lobby');
  step('E at an employee\'s computer: walked to the elevator and down to the lobby', { hint: deskHint, frames, arrived: { ...arrived, toasts: arrived.toasts.filter((t) => t.includes('保安')) }, otherVisitorHeard: seenByB });

}

async function bossOffice() {
  // ---- An office with a boss: the switch in the people list ------------------------------------------
  const repo = path.join(home, 'repo');
  await mkdir(repo);
  execFileSync('git', ['init', '-q', repo]);
  const cfg = sourceConfig(['--source', 'herdr', '--port', String(OFFICE_PORT), '--home', path.join(home, 'state')]);
  const office = await startServer(cfg, { lanVisitor: { port: LAN_VISITOR_PORT }, features: { ...NO_FEATURES, king: '老板' }, herdr: fakeHerdr(repo) });
  servers.push(office);
  const obase = `http://127.0.0.1:${OFFICE_PORT}`;
  const boss = await open(obase, '老板');
  const guest = await open(`http://127.0.0.1:${LAN_VISITOR_PORT}`, '路过的访客');
  const bossMe = await boss.evaluate(() => window.__office.store.me);
  const guestMe = await guest.evaluate(() => window.__office.store.me);
  assert.ok(bossMe.canGrantTerminals && !bossMe.visitor, 'the cookie-free local observer may grant');
  assert.ok(guestMe.visitor && !guestMe.canGrantTerminals, 'the LAN entrance always stamps visitor identity');
  const guestId = await guest.evaluate(() => window.__office.store.you);
  // Both on the floor where the employees work.
  const work = await guest.evaluate(() => window.__office.store.floors.find((f) => f.workers > 0)?.id);
  assert.ok(work, 'a floor with employees at work');
  for (const p of [boss, guest]) {
    await p.evaluate((id) => window.__office.switchFloor(id), work);
    await p.waitForFunction((id) => window.__office.store.floor === id, work);
  }
  await guest.waitForTimeout(2000);

  // Without leave first: E at a computer brings the guard (the failure path).
  if (process.env.DEBUG_DESKS) console.log(await guest.evaluate(() => ({ floor: window.__office.store.floor, floors: window.__office.store.floors.map((f) => [f.id, f.workers]), me: window.__office.store.me })));
  await guest.waitForFunction(() => window.__office.store.workers.size > 0, null, { timeout: 20000 });
  if (process.env.DEBUG_DESKS) console.log(await guest.evaluate(() => ({ floor: window.__office.store.floor, workers: [...window.__office.store.workers.values()].map((w) => [w.name, w.deskId]), kinds: [...new Set(window.__office.office.interactables.map((i) => i.kind))], desks: window.__office.office.interactables.filter((i) => i.deskId).slice(0, 6).map((i) => [i.kind, i.deskId]) })));
  assert.ok(await atDesk(guest), 'the visitor at an employee\'s computer');
  await guest.waitForTimeout(1500);
  const autoWatch = guest.sent.filter((m) => m.t === 'live.watch' && m.workerIds?.length).length;
  assert.equal(autoWatch, 0, 'the LAN visitor page never automatically subscribes to terminals');
  assert.equal(guest.received.filter((m) => m.t === 'guard.escort').length, 0, 'looking at a LAN-office desk causes no escort');
  step('unauthorized LAN visitor sends no automatic live.watch', { requests: autoWatch });
  await guest.keyboard.press('KeyE');
  await guest.waitForFunction(() => window.__office.player.rig !== null, null, { timeout: 5000 });
  await guest.waitForTimeout(2600);
  await shot(guest, '07-未授权按E被保安带走.png');
  await guest.waitForFunction(() => window.__office.player.rig === null, null, { timeout: 15000 });
  await guest.waitForTimeout(1500);
  step('without leave, the visitor in the boss\'s office is walked out too');

  // The boss lets them look.
  const chip = boss.locator('.dock-panel').filter({ hasText: '同事' });
  if ((await chip.getAttribute('aria-pressed')) !== 'true') await chip.click();
  await boss.locator('#people-panel').waitFor({ state: 'visible' });
  const sw = boss.locator(`#people li[data-peer="${guestId}"] .grant-switch`);
  await sw.waitFor();
  assert.equal(await sw.getAttribute('aria-checked'), 'false');
  assert.equal(await sw.getAttribute('aria-label'), '可以看终端');
  assert.equal(await boss.locator('#people li .grant-switch').count(), 1, 'a switch only next to the visitor');
  assert.equal(await guest.locator('.grant-switch').count(), 0, 'the visitor sees no switch');
  await sw.click();
  await guest.waitForFunction((id) => window.__office.store.peers.get(id)?.visitor?.terminals === true, guestId, { timeout: 5000 });
  assert.equal(await boss.locator(`#people li[data-peer="${guestId}"]`).evaluate((li) => li.dataset.peer), guestId, 'the row stays the visitor\'s (no walk over)');
  await boss.locator(`#people li[data-peer="${guestId}"] .grant-switch[aria-checked="true"]`).waitFor();
  // The boss out on the floor for the picture, not in the elevator the floor list left them in.
  await stand(boss, { x: -2, z: 6, fx: -10, fz: -3 });
  await shot(boss, '08-老板在成员列表打开可以看终端.png');
  step('the boss turns on 可以看终端 for the visitor in the people list');

  // Now the visitor can look at a terminal, and only look.
  // Back up to the floor where they work (Security left them in the lobby).
  await guest.evaluate((id) => window.__office.switchFloor(id), work);
  await guest.waitForFunction((id) => window.__office.store.floor === id, work);
  await guest.waitForTimeout(2000);
  assert.ok(await atDesk(guest), 'back at an employee\'s computer');
  await guest.keyboard.press('KeyE');
  await guest.locator('[role=dialog] .xterm').first().waitFor({ timeout: 10000 });
  await guest.waitForTimeout(3000);
  const card = await guest.evaluate(() => {
    const c = document.querySelector('[role=dialog]');
    return { kind: c.className, text: c.innerText.slice(0, 160).replace(/\s*\n\s*/g, ' | '), screen: (c.querySelector('.xterm-rows, .xterm-screen')?.textContent ?? '').slice(0, 120), inputs: c.querySelectorAll('textarea:not(.xterm-helper-textarea), input:not([type=hidden])').length, rig: window.__office.player.rig !== null };
  });
  assert.ok(!card.rig, 'nobody comes for them');
  assert.equal(card.inputs, 0, 'and there is nothing to type into');
  // The real keyboard path cannot reach a pane, even if this LAN visitor page sends keys.
  const beforeActions = paneActions.length, beforeMessages = guest.sent.length;
  await guest.keyboard.type('ls');
  await guest.waitForTimeout(500);
  assert.equal(paneActions.length, beforeActions, 'visitor keyboard input never reaches a Herdr action');
  card.inputRequests = guest.sent.slice(beforeMessages).filter(m => ['term.input', 'live.input', 'desk.reply'].includes(m.t)).length;
  card.forwardedActions = paneActions.length - beforeActions;
  const screenText = await guest.evaluate(() => document.querySelector('.live-view')?.screenText?.() ?? '');
  assert.match(screenText, /模拟窗格/, 'the authorized terminal actually painted its fixture text');
  card.screen = screenText.slice(0, 120);
  await shot(guest, '09-授权后访客只读看终端.png');
  step('with leave, the visitor looks at a terminal, read only', card);
}
