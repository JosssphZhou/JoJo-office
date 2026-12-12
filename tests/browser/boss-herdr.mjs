// Headless evidence for the boss's whole herdr on the boss's computer in the loft. Run it against a disposable local
// office in the herdr source on 127.0.0.1:4776 started with AGENT_OFFICE_BOSS_HERDR=1 and AGENT_OFFICE_BOSS_OFFICE=1,
// whose herdr client is attached to a herdr test session made for the run (AGENT_OFFICE_BOSS_HERDR_SESSION and
// AGENT_OFFICE_BOSS_HERDR_TTY); `th` is a command that runs herdr against that test session only:
//
//   node tests/browser/boss-herdr.mjs http://127.0.0.1:4776 <out> <th>
//
// It walks up to the desk, looks at the monitor (the hint is 老板电脑 [E] herdr [J] 小丑牌), presses E and waits for
// the whole herdr. It presses Esc (herdr gets it, the window stays), switches workspaces with herdr's own keys,
// splits a new pane and closes it again with `exit`, pastes text (inside bracketed-paste marks) and an image, scrolls,
// and resizes the browser. ⌘Esc hides the window, the server is told (live.visible false) and sends no screen while
// it is hidden, and mouse-look is back. E brings back the same terminal. Every step is checked against what the
// test session says (`th workspace list`, `th pane list`) and what went over the socket.
//
// With an office on 127.0.0.1:4777 started without AGENT_OFFICE_BOSS_HERDR, it checks the failure path instead:
// no route, no E in the hint, and E opens no herdr.
import { chromium } from 'playwright-core';
import { mkdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const [base, out, th] = process.argv.slice(2);
const port = new URL(base ?? 'http://x').port;
if (!base || !out || !['4776', '4777'].includes(port) || new URL(base).hostname !== '127.0.0.1') throw new Error('Use a test office on 127.0.0.1:4776 (herdr on) or 4777 (herdr off)');
const on = port === '4776';
if (on && !th) throw new Error('Give the command that runs herdr against the test session');
const DPR = Number(process.env.DPR ?? 2);
const angle = process.platform === 'darwin' ? 'metal' : 'swiftshader';
// Optional Linux CPU evidence, against the disposable office PID supplied by its launcher.
const cpuSeconds = Number(process.env.BOSS_HERDR_CPU_SECONDS ?? 0);
const officePid = Number(process.env.BOSS_HERDR_TEST_PID ?? 0);
if (cpuSeconds && (process.platform !== 'linux' || !Number.isInteger(officePid) || officePid <= 0 || cpuSeconds < 1 || cpuSeconds > 60)) throw new Error('CPU checks need a Linux test-office PID and 1..60 seconds');
await mkdir(out, { recursive: true });

const log = [];
const note = (what, value) => { log.push({ what, value }); console.log(JSON.stringify({ what, value })); };
const errors = [];
const session = (...args) => JSON.parse(execFileSync(th, args, { encoding: 'utf8' })).result;
const workspaces = () => session('workspace', 'list').workspaces.map((w) => ({ id: w.workspace_id, label: w.label, focused: w.focused }));
const panes = () => session('pane', 'list').panes.map((p) => p.pane_id);

/** A browser whose page is `w` x `h` CSS pixels at a real device scale factor (--window-size counts the frame, so it is measured and corrected once). */
async function open(w, h) {
  let browser, page, extra = 0;
  for (let i = 0; i < 2; i++) {
    browser = await chromium.launch({ headless: true, channel: 'chromium', args: ['--use-gl=angle', `--use-angle=${angle}`, '--enable-gpu', '--ignore-gpu-blocklist', `--force-device-scale-factor=${DPR}`, `--window-size=${w},${h + extra}`] });
    const context = await browser.newContext({ viewport: null, locale: 'zh-CN' });
    await context.addInitScript(() => {
      if (!localStorage.getItem('agent-office.profile')) localStorage.setItem('agent-office.profile', JSON.stringify({ name: '老板', color: '#4f86f7', look: { skin: 2, hair: 1, style: 0 } }));
    });
    page = await context.newPage();
    const inner = await page.evaluate(() => [innerWidth, innerHeight]);
    if (inner[1] === h || i === 1) break;
    extra = h - inner[1];
    await browser.close();
  }
  return { browser, page };
}

async function resize(page, w, h) {
  const cdp = await page.context().newCDPSession(page);
  try {
    const { windowId } = await cdp.send('Browser.getWindowForTarget');
    await cdp.send('Browser.setContentsSize', { windowId, width: w, height: h });
    await page.waitForFunction(({ w, h }) => innerWidth === w && innerHeight === h, { w, h });
    // With software 3D rendering, the window's resize event may follow the CDP reply by several frames.
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  } finally {
    await cdp.detach();
  }
}

const { browser, page } = await open(1440, 900);
page.setDefaultTimeout(20000);
page.on('pageerror', (e) => errors.push(e.message));
/** What the page sent and got over the office's socket, for the boss's herdr. */
const sent = [], got = [];
page.on('websocket', (ws) => {
  ws.on('framesent', (f) => { try { const m = JSON.parse(f.payload); if (/^live\./.test(m.t)) sent.push({ at: Date.now(), ...m, data: m.data?.slice(0, 80) }); } catch {} });
  ws.on('framereceived', (f) => { try { const m = JSON.parse(f.payload); if (/^live\./.test(m.t)) got.push({ at: Date.now(), t: m.t, workerId: m.workerId, cols: m.cols, rows: m.rows, ok: m.ok, reason: m.reason }); } catch {} });
});
const shot = (name) => page.screenshot({ path: `${out}/${name}.png` });
const frames = async (n = 6) => {
  const f = await page.evaluate(() => window.__office.renderer.info.render.frame);
  await page.waitForFunction(({ f, n }) => window.__office.renderer.info.render.frame > f + n, { f, n });
};
const hint = () => page.evaluate(() => (document.querySelector('#hint')?.classList.contains('hidden') ? '(hidden)' : document.querySelector('#hint')?.textContent));
const stand = async (x, z, y, yaw = null) => {
  await page.evaluate(({ x, z, y, yaw }) => { const p = window.__office.player; p.stand(); p.clearKeys(); p.pos.set(x, y, z); p.vy = 0; p.camYaw = yaw ?? window.__bossOffice.desk.screen.parent.rotation.y; p.camPitch = 0.35; p.camDist = 3.2; p.updateCamera(true); }, { x, z, y, yaw });
  await frames(12);
};
const screen = () => page.evaluate(() => document.querySelector('.boss-herdr-window .live-view')?.screenText() ?? '');
const windowShown = () => page.evaluate(() => !!document.querySelector('.boss-herdr-layer.shown'));
/**
 * Before anything goes to herdr: the terminal shows the test session made for the run (its two workspaces, and no
 * machine but this Mac), and that session is the one `th` reaches. Otherwise the run stops before the key goes out.
 */
const own = async (what) => {
  const text = await screen();
  const labels = workspaces().map((w) => w.label).sort().join(',');
  const ok = labels === '测试一,测试二' && /测试一/.test(text) && /测试二/.test(text) && !/▼|MacBook|windows|connecting|machines/.test(text);
  if (!ok) throw new Error(`not the test session before ${what}: workspaces ${labels}`);
};
/** Presses keys, once the terminal is checked to be the test session's, and waits for herdr's screen to follow. */
const keys = async (...ks) => { await own(ks.join(' ')); for (const k of ks) { await page.keyboard.press(k); await page.waitForTimeout(250); } await page.waitForTimeout(700); };

async function cpuOver() {
  const ticks = () => {
    const stat = readFileSync(`/proc/${officePid}/stat`, 'utf8');
    const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
    return Number(fields[11]) + Number(fields[12]);
  };
  const hz = Number(execFileSync('getconf', ['CLK_TCK'], { encoding: 'utf8' }));
  const cdp = await browser.newBrowserCDPSession();
  try {
    const before = (await cdp.send('SystemInfo.getProcessInfo')).processInfo;
    const startTicks = ticks(), start = performance.now(), startFrames = got.filter(m => m.workerId === 'boss-herdr' && m.t === 'live.frame').length;
    await page.waitForTimeout(cpuSeconds * 1000);
    const elapsed = (performance.now() - start) / 1000;
    const after = (await cdp.send('SystemInfo.getProcessInfo')).processInfo;
    const browserPercent = {};
    for (const process of after) {
      const old = before.find(p => p.id === process.id);
      if (old) browserPercent[process.type] = (browserPercent[process.type] ?? 0) + (process.cpuTime - old.cpuTime) / elapsed * 100;
    }
    return { seconds: elapsed, serverPercent: (ticks() - startTicks) / hz / elapsed * 100, browserPercent,
      frames: got.filter(m => m.workerId === 'boss-herdr' && m.t === 'live.frame').length - startFrames };
  } finally { await cdp.detach(); }
}

async function main() {
  await page.goto(base);
  await page.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'), null, { timeout: 60000 });
  if (await page.locator('.elevator .close').isVisible()) await page.locator('.elevator .close').click();
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__office.player.enabled);
  const status = await page.evaluate(async () => { const r = await fetch('/boss/herdr/status'); return { status: r.status, body: r.status === 200 ? await r.json() : null }; });
  note('GET /boss/herdr/status', status);

  // Walking up to the desk in third person: what you stand at first is the boss's chair.
  const seat = await page.evaluate(() => { const i = window.__office.office.interactables.find((i) => i.kind === 'seat' && i.seatId === 'boss-chair'); return { x: i.x, y: i.y, z: i.z }; });
  const desk = await page.evaluate(() => { const i = window.__office.office.interactables.find((i) => i.kind === 'bossoffice'); return { x: i.x, y: i.y, z: i.z }; });
  note('computer and chair', { desk, seat });
  await stand(seat.x, seat.z, seat.y);
  note('hint walking up, third person', await hint());
  await shot('01-走近老板桌-第三人称');

  // In first person beside the chair, looking at the monitor.
  await page.keyboard.press('Tab');
  await page.getByRole('menuitem', { name: /设置/ }).press('Enter');
  await page.getByRole('radio', { name: /第一人称/ }).press('Enter');
  await page.locator('.settings .close').press('Enter');
  await page.waitForFunction(() => window.__office.player.locked);
  await page.evaluate(() => { const p = window.__office.player; p.lookPitch = -0.35; p.updateCamera(true); });
  await frames(12);
  const atDesk = await hint();
  note('hint at the monitor, first person', atDesk);
  await shot('02-走近提示栏');
  assert.ok(!atDesk.includes('·'), 'no middle dot in the hint');

  if (!on) {
    // The failure path: the switch is off.
    assert.equal(status.status, 404, 'no herdr route with the switch off');
    assert.ok(!/herdr/.test(atDesk), 'no E for herdr in the hint');
    assert.equal(await page.evaluate(() => window.__bossOffice.herdr.allowed()), false);
    await page.keyboard.press('KeyE');
    await page.waitForTimeout(1500);
    assert.equal(await page.locator('.boss-herdr-window').count(), 0, 'E opens no herdr');
    assert.equal(sent.filter((m) => m.workerId === 'boss-herdr').length, 0, 'nothing asked of the herdr');
    note('E with the switch off', 'no herdr window');
    await page.keyboard.press('Meta+Escape');
    await shot('03-开关关闭按E');
    return;
  }

  assert.equal(status.status, 200);
  assert.equal(atDesk, '老板电脑Eherdr' + (/J小丑牌/.test(atDesk) ? 'J小丑牌' : ''), 'the hint is 老板电脑 [E] herdr [J] 小丑牌');

  // The test session starts on 测试一, whatever a run before left focused.
  execFileSync(th, ['workspace', 'focus', 'w1']);
  // E: the whole herdr, as big as the browser's window, with the test session on it.
  await page.keyboard.press('KeyE');
  await page.waitForSelector('.boss-herdr-window');
  await page.waitForFunction(() => document.querySelector('.boss-herdr-window .live-view')?.dataset.ready === 'true', null, { timeout: 30000 });
  await page.waitForTimeout(800);
  const first = await screen();
  // Before any key goes to herdr: the test session must show this Mac's own workspaces and no other machine, or a
  // key could land in a real session on another computer. Anything else stops the run here.
  const machines = first.split('\n').filter((l) => /▼/.test(l)).map((l) => l.replace(/^.*▼\s*/, '').trim().split(/\s{2,}/)[0]);
  note('machines on the screen', machines);
  assert.ok(machines.every((m) => m === 'Local') && !/MacBook|windows|connecting/.test(first), `the test session shows another machine: ${machines.join(', ')}`);
  assert.match(first, /测试一/, 'herdr shows the test session');
  assert.equal(workspaces().find((w) => w.focused)?.label, '测试一');
  const geometry = await page.evaluate(() => {
    const w = document.querySelector('.boss-herdr-window').getBoundingClientRect();
    const host = document.querySelector('.boss-herdr-window .live-host').getBoundingClientRect();
    return { page: [innerWidth, innerHeight], window: [w.width, w.height], terminal: [Math.round(host.width), Math.round(host.height)], renderer: document.querySelector('.boss-herdr-window .live-view').dataset.renderer, font: document.querySelector('.boss-herdr-window .xterm-rows')?.style.fontSize };
  });
  note('opened', { geometry, frame: got.filter((m) => m.workerId === 'boss-herdr').at(-1), sentFirst: sent.filter((m) => m.workerId === 'boss-herdr')[0] });
  assert.deepEqual(geometry.window, geometry.page, 'the window is the whole browser window');
  assert.equal(sent.find((m) => m.workerId === 'boss-herdr')?.t, 'live.open');
  await shot('04-打开后的完整herdr');

  // Esc goes to herdr: the window stays.
  const before = sent.length;
  await keys('Escape');
  assert.equal(await windowShown(), true, 'Esc does not close the window');
  assert.ok(sent.slice(before).some((m) => m.t === 'live.input' && m.workerId === 'boss-herdr' && m.keys?.[0] === 'esc'), 'Esc went to herdr');
  note('Esc', { shown: await windowShown(), sent: sent.slice(before) });

  // Switching workspaces with herdr's own keys: the picker (Ctrl+Alt+W), down to 测试二, Enter.
  await keys('Control+Alt+KeyW');
  await shot('05-工作区选择');
  await keys('ArrowDown', 'Enter');
  const switched = workspaces();
  note('workspaces after the picker', switched);
  assert.equal(switched.find((w) => w.focused)?.label, '测试二', 'switched to 测试二');
  await page.waitForFunction(() => /测试二/.test(document.querySelector('.boss-herdr-window .live-view').screenText()));
  await shot('06-切到测试二');

  // A new pane (herdr's prefix, Ctrl+B, then V), closed again by typing exit in it.
  const panesBefore = panes();
  await keys('Control+KeyB', 'KeyV');
  await page.waitForTimeout(800);
  const panesSplit = panes();
  note('panes after Ctrl+B V', { before: panesBefore, after: panesSplit });
  assert.equal(panesSplit.length, panesBefore.length + 1, 'a new pane');
  await shot('07-新建测试窗格');
  await own('exit');
  await page.keyboard.type('exit');
  await keys('Enter');
  await page.waitForTimeout(1200);
  const panesClosed = panes();
  note('panes after exit', panesClosed);
  assert.equal(panesClosed.length, panesBefore.length, 'the new pane is closed');
  await shot('08-关掉测试窗格');

  // Pasting text goes in bracketed-paste marks, and an image goes up as a file; the wheel goes to herdr.
  await own('paste');
  const pasteFrom = sent.length;
  await page.evaluate(() => {
    const host = document.querySelector('.boss-herdr-window .live-host');
    const text = new DataTransfer(); text.setData('text/plain', 'echo 粘贴测试');
    host.dispatchEvent(new ClipboardEvent('paste', { clipboardData: text, bubbles: true, cancelable: true }));
  });
  await page.waitForTimeout(500);
  const pasted = sent.slice(pasteFrom).find((m) => m.t === 'live.input' && m.workerId === 'boss-herdr' && m.data);
  note('pasted text', pasted);
  assert.ok(pasted?.data.startsWith('\x1b[200~') && pasted.data.endsWith('\x1b[201~'), 'bracketed paste');
  await keys('Control+KeyU');
  const imageFrom = got.length;
  await page.evaluate(async () => {
    const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a6S0AAAAASUVORK5CYII='), (c) => c.charCodeAt(0));
    const image = new DataTransfer(); image.items.add(new File([png], 'dot.png', { type: 'image/png' }));
    document.querySelector('.boss-herdr-window .live-host').dispatchEvent(new ClipboardEvent('paste', { clipboardData: image, bubbles: true, cancelable: true }));
  });
  await page.waitForTimeout(1500);
  const imaged = got.slice(imageFrom).find((m) => m.t === 'live.imaged');
  note('pasted image', { sent: sent.filter((m) => m.t === 'live.image').length, imaged });
  assert.ok(sent.some((m) => m.t === 'live.image' && m.workerId === 'boss-herdr'), 'the image went to the server');
  assert.equal(imaged?.ok, true, 'the server took the image');
  await keys('Control+KeyU');
  await own('wheel');
  const box = await page.locator('.boss-herdr-window .live-host').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, -300);
  await page.waitForTimeout(400);
  await page.mouse.wheel(0, 300);
  await page.waitForTimeout(400);
  assert.ok(sent.some((m) => m.t === 'live.scroll' && m.workerId === 'boss-herdr'), 'the wheel went to herdr');

  // The browser window changes size: the window follows it, and the terminal fits inside.
  for (const [w, h] of [[1100, 800], [1920, 1080]]) {
    await resize(page, w, h);
    await page.waitForTimeout(1200);
    const g = await page.evaluate(() => {
      const win = document.querySelector('.boss-herdr-window').getBoundingClientRect();
      const host = document.querySelector('.boss-herdr-window .live-host').getBoundingClientRect();
      return { page: [innerWidth, innerHeight], window: [win.width, win.height], font: Number(document.querySelector('.boss-herdr-window .live-view').dataset.font), terminal: [Math.round(host.left), Math.round(host.top), Math.round(host.width), Math.round(host.height)], inside: host.left >= 0 && host.top >= 0 && host.right <= innerWidth + 0.5 && host.bottom <= innerHeight + 0.5 };
    });
    note(`window at ${w}x${h}`, g);
    assert.deepEqual(g.page, [w, h], 'the browser contents reached the requested size');
    assert.deepEqual(g.window, g.page);
    assert.ok(g.inside, 'the terminal is inside the window');
    await shot(`09-浏览器${w}x${h}`);
  }
  await resize(page, 1440, 900);
  await page.waitForTimeout(800);

  let shownCpu, cpuPane;
  if (cpuSeconds) {
    await own('CPU output');
    cpuPane = session('pane', 'list').panes.find(p => p.focused && p.workspace_id === switched.find(w => w.focused).id).pane_id;
    execFileSync(th, ['pane', 'run', cpuPane, 'for i in $(seq 1 600); do printf "BOSS_CPU_%s\\n" "$i"; sleep 0.1; done']);
    await page.waitForTimeout(1000);
    shownCpu = await cpuOver();
  }

  // ⌘Esc: the window hides, the server is told and sends nothing while it is hidden, and mouse-look is back.
  const hideFrom = sent.length;
  await page.locator('.boss-herdr-window .live-host').click({ position: { x: 20, y: 20 } });
  await page.keyboard.press('Meta+Escape');
  await page.waitForFunction(() => !document.querySelector('.boss-herdr-layer.shown'));
  const hiddenAt = Date.now();
  note('⌘Esc sent', sent.slice(hideFrom));
  assert.ok(sent.slice(hideFrom).some((m) => m.t === 'live.visible' && m.workerId === 'boss-herdr' && m.visible === false), 'the server is told it is hidden');
  if (cpuSeconds) {
    await page.waitForTimeout(500);
    const hiddenCpu = await cpuOver();
    note('CPU', { load: '10 output lines per second; percentage of one core', angle, shown: shownCpu, hidden: hiddenCpu });
    assert.equal(hiddenCpu.frames, 0, 'CPU sample also receives no hidden frames');
    execFileSync(th, ['pane', 'send-keys', cpuPane, 'ctrl+c']);
    await page.waitForTimeout(500);
  }
  // Output in the test session while hidden.
  const focused = session('pane', 'list').panes.find((p) => p.focused && p.workspace_id === switched.find((w) => w.focused).id);
  execFileSync(th, ['pane', 'run', focused.pane_id, 'echo 藏起来时的输出']);
  await page.waitForTimeout(2500);
  const whileHidden = got.filter((m) => m.at > hiddenAt + 300 && m.workerId === 'boss-herdr' && m.t === 'live.frame');
  note('frames while hidden', whileHidden.length);
  assert.equal(whileHidden.length, 0, 'no screen while hidden');
  await frames(12);
  const after = await page.evaluate(() => ({ locked: window.__office.player.locked, enabled: window.__office.player.enabled, kept: document.querySelectorAll('.boss-herdr-window .live-view').length }));
  note('after ⌘Esc', after);
  assert.equal(after.kept, 1, 'the terminal is kept');
  assert.equal(after.enabled, true);
  assert.equal(after.locked, true, 'mouse-look resumes without another click');
  note('hint after ⌘Esc', await hint());
  await shot('10-收起回到阁楼');

  // E again: the same terminal, with the screen as it is now.
  const backFrom = sent.length;
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => !!document.querySelector('.boss-herdr-layer.shown'));
  await page.waitForFunction(() => /藏起来时的输出/.test(document.querySelector('.boss-herdr-window .live-view').screenText()), null, { timeout: 10000 });
  note('E again sent', sent.slice(backFrom));
  assert.equal(await page.evaluate(() => document.querySelectorAll('.boss-herdr-window .live-view').length), 1, 'the same terminal');
  // The text is in the terminal before it is painted: the terminal holds a burst of frames back for up to 100 ms (live-terminal/view.ts).
  await page.waitForTimeout(400);
  await shot('11-再按E回来');
  const closeFrom = sent.length;
  await page.locator('.boss-herdr-window button.close').click();
  await page.waitForFunction(() => !document.querySelector('.boss-herdr-layer.shown') && window.__office.player.locked);
  const closed = await page.evaluate(() => ({ locked: window.__office.player.locked, kept: document.querySelectorAll('.boss-herdr-window .live-view').length }));
  assert.equal(closed.kept, 1, 'the close button keeps the terminal');
  assert.ok(sent.slice(closeFrom).some(m => m.t === 'live.visible' && m.workerId === 'boss-herdr' && m.visible === false));
  note('✕ closes and resumes mouse-look', closed);
  await shot('12-点叉收起');
}
try {
  await main();
  note('result', 'pass');
} catch (e) {
  note('failure', String(e));
  await shot('failure').catch(() => {});
  process.exitCode = 1;
} finally {
  note('page errors', errors);
  await writeFile(`${out}/log.json`, JSON.stringify(log, null, 2));
  await browser.close();
}
