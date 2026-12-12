// Isolated live Herdr test session only. Never run against the office on port 4610.
// The server on 4720 runs with HERDR_BIN_PATH pointing at a wrapper that adds `--session <name>`, and
// OFFICE_TEST_SESSION names that session; its pane (OFFICE_TEST_PANE, w1:p1) is marked as an agent
// (`herdr pane report-agent`) and is a zsh the script may type into. Only that pane is typed into, and
// the failure path splits a pane of its own off it and closes that one.
// Usage: node tests/browser/terminal-parity.mjs http://127.0.0.1:4720 <evidence dir>
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
const [base, out] = process.argv.slice(2);
if (base !== 'http://127.0.0.1:4720' || !out || !process.env.OFFICE_TEST_SESSION) throw new Error('Use the isolated server on 4720, OFFICE_TEST_SESSION and an evidence directory');
const session = process.env.OFFICE_TEST_SESSION;
const paneId = process.env.OFFICE_TEST_PANE || 'w1:p1';
const herdr = (...args) => execFileSync('herdr', ['--session', session, ...args], { encoding: 'utf8' });
const visible = (pane = paneId) => herdr('pane', 'read', pane, '--source', 'visible');
const run = (cmd, pane = paneId) => { herdr('pane', 'send-text', pane, cmd); herdr('pane', 'send-keys', pane, 'enter'); };
const away = () => JSON.parse(herdr('pane', 'get', paneId)).result.pane.scroll.offset_from_bottom;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, what, ms = 8000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out: ${what}`);
    await sleep(100);
  }
};
await mkdir(out, { recursive: true });
// What the pane's program receives, byte for byte: it turns on the keyboard modes it is given
// (k = kitty keyboard, b = bracketed paste, m = SGR mouse) and writes each read to a log.
const echo = `${out}/keyecho.py`, log = `${out}/keyecho.log`;
await writeFile(echo, `import sys, os, tty, termios, select
fd = sys.stdin.fileno(); old = termios.tcgetattr(fd); modes = sys.argv[1]; tty.setraw(fd)
seqs = {'b': '\\x1b[?2004h', 'm': '\\x1b[?1000h\\x1b[?1002h\\x1b[?1006h', 'k': '\\x1b[>1u'}
sys.stdout.write(''.join(seqs[c] for c in modes) + 'KEYECHO ' + modes + '\\r\\n'); sys.stdout.flush()
out = open(sys.argv[2], 'a')
try:
  while True:
    if not select.select([fd], [], [], 60)[0]: break
    b = os.read(fd, 4096); out.write(repr(b) + '\\n'); out.flush()
    if b == b'q': break
finally:
  sys.stdout.write('\\x1b[?2004l\\x1b[?1000l\\x1b[?1002l\\x1b[?1006l\\x1b[<u'); sys.stdout.flush(); termios.tcsetattr(fd, termios.TCSADRAIN, old)
`);
const echoing = async (modes) => {
  await writeFile(log, '');
  run(`clear; python3 ${echo} ${modes} ${log}`);
  await until(() => visible().includes(`KEYECHO ${modes}`), 'keyecho started');
  await sleep(500);
};
const received = async () => (await readFile(log, 'utf8')).trim().split('\n').filter(Boolean);
/** Quits keyecho by typing q in the page, and waits until it has. */
const quit = async (page) => {
  await page.keyboard.press('q');
  await until(async () => (await received()).includes("b'q'"), 'keyecho quit');
  await sleep(300);
};

// A keyecho left over from an earlier run quits on q; a half-typed line is dropped with Ctrl+C.
if (!process.env.LOOK_ONLY) { herdr('pane', 'send-text', paneId, 'q'); await sleep(300); herdr('pane', 'send-keys', paneId, 'ctrl+c'); await sleep(300); run("printf '\\033[?1049l\\033[?1007l\\033[?1000l\\033[?1002l\\033[?1006l\\033[?2004l\\033[<u'"); await sleep(300); }
const browser = await chromium.launch({ headless: true, channel: 'chromium', args: ['--force-device-scale-factor=2'] });
const results = {};
let page;
try {
  const context = await browser.newContext({ viewport: { width: Number(process.env.VIEW_W || 1728), height: Number(process.env.VIEW_H || 1080) }, deviceScaleFactor: 2 });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
  await context.addInitScript(() => {
    localStorage.setItem('agent-office.profile', JSON.stringify({ name: '终端对照', color: '#4f86f7', look: { skin: 2, hair: 1, style: 0 } }));
    localStorage.setItem('agent-office.settings', JSON.stringify({ muted: true, notify: false, view: 'third' }));
  });
  page = await context.newPage();
  page.setDefaultTimeout(15000);
  const errors = [], sent = [];
  page.on('websocket', ws => ws.on('framesent', e => { try { sent.push(JSON.parse(e.payload)); } catch {} }));
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(base);
  await page.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading') && window.__office.store.workers.size >= 1, null, { timeout: 60000 });
  const workerId = await page.evaluate(() => [...window.__office.store.workers.keys()][0]);
  const stand = async (who = workerId) => {
    await page.evaluate(id => {
      const o = window.__office, d = o.plan().byId.get(o.store.workers.get(id).deskId);
      o.player.pos.set(d.x + Math.sin(d.rotY) * 2.4, 0, d.z + Math.cos(d.rotY) * 2.4);
      o.player.camYaw = d.rotY; o.player.lookPitch = -.2; o.player.camDist = 4; o.player.camPitch = .35;
    }, who);
    await page.waitForTimeout(800);
  };
  const open = async (who = workerId) => {
    await stand(who);
    await page.keyboard.press('e');
    await page.locator('.live-terminal .live-view[data-ready="true"]').waitFor();
    await page.waitForTimeout(500);
  };
  const shot = (name) => page.screenshot({ path: `${out}/${name}.png` });
  const screenText = (where = '.live-terminal') => page.evaluate(sel => document.querySelector(`${sel} .live-view`)?.screenText() ?? '', where);
  const isOpen = () => page.locator('.live-terminal').count().then(n => n > 0);

  // 1. Look: the pane at its own size, Ghostty's font, colors and grid.
  if (!process.env.LOOK_ONLY) { run(`clear; ${process.env.SAMPLE || 'echo sample'}`); await sleep(800); }
  await open();
  results.look = await page.evaluate(() => {
    const view = document.querySelector('.live-terminal .live-view'), screen = view.querySelector('.xterm-screen');
    return { renderer: view.dataset.renderer, screen: [screen.offsetWidth, screen.offsetHeight], window: [document.querySelector('.live-terminal').offsetWidth, document.querySelector('.live-terminal').offsetHeight] };
  });
  const size = JSON.parse(herdr('pane', 'layout', '--pane', paneId)).result.layout.panes.find(p => p.pane_id === paneId).rect;
  results.look.paneRect = size;
  await page.waitForTimeout(700);
  await page.locator('.live-terminal .xterm-screen').screenshot({ path: `${out}/01-office-screen.png` });
  await shot('01-open');
  // LOOK_ONLY=1 stops here: the screenshot to put beside Ghostty's, with the pane left as it is.
  if (process.env.LOOK_ONLY) { await writeFile(`${out}/results.json`, JSON.stringify(results, null, 2)); console.log(JSON.stringify(results)); process.exit(0); }

  // 2. Typing, Chinese included.
  await page.keyboard.insertText("printf 'PARITY_%s_中文\\n' TYPED");
  await page.keyboard.press('Enter');
  await until(() => /^PARITY_TYPED_中文$/m.test(visible()), 'typed command ran');
  await shot('02-typed');

  // 3. Keys reach the program as herdr encodes them for its keyboard mode (kitty here, as Claude Code and Codex ask).
  await echoing('k');
  const keys = [['Escape', "b'\\x1b[27u'"], ['Shift+Tab', "b'\\x1b[9;2u'"], ['Shift+Enter', "b'\\x1b[13;2u'"], ['Alt+KeyX', "b'\\x1b[120;3u'"],
    ['Control+KeyC', "b'\\x1b[99;5u'"], ['Home', "b'\\x1b[H'"], ['PageUp', "b'\\x1b[5~'"], ['F5', "b'\\x1b[15~'"], ['ArrowUp', "b'\\x1b[A'"], ['Alt+ArrowLeft', "b'\\x1b[98;3u'"]];
  for (const [k] of keys) { await page.keyboard.press(k); await sleep(120); }
  // Reads can carry two keys at once; what counts is the bytes, in order.
  const bytes = (reads) => reads.map(r => r.slice(2, -1)).join('');
  const wanted = bytes(keys.map(k => k[1]));
  await until(async () => bytes(await received()).length >= wanted.length, 'every key arrived');
  results.keys = await received();
  assert.equal(bytes(results.keys), wanted);
  assert.ok(await isOpen(), 'Esc went to the pane and left the window open');
  await quit(page);
  await shot('03-keys');

  // 4. A paste goes in as one bracketed paste, as Ghostty pastes into herdr.
  await echoing('b');
  await page.evaluate(() => {
    const data = new DataTransfer(); data.setData('text/plain', 'line one\nline 二');
    document.querySelector('.live-terminal .xterm-helper-textarea').dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await until(async () => (await received()).length >= 1, 'paste arrived');
  results.paste = await received();
  assert.equal(results.paste.join(''), String.raw`b'\x1b[200~line one\rline \xe4\xba\x8c\x1b[201~'`);
  await quit(page);

  // 5. The wheel over a program that asked for the mouse reaches it as wheel events (herdr encodes them).
  await echoing('m');
  const box = await page.locator('.live-terminal .xterm-screen').boundingBox();
  await page.mouse.move(box.x + 200, box.y + 200);
  await page.mouse.wheel(0, -120);
  try { await until(async () => (await received()).some(l => l.includes('[<64;')), 'wheel reached the program'); }
  catch (e) {
    results.diag = { scrolls: sent.filter(m => m.t === 'live.scroll'), log: await received(), host: await page.evaluate(() => { const h = document.querySelector('.live-terminal .live-host'); const v = h.closest('.live-view'); return { top: h.scrollTop, sh: h.scrollHeight, ch: h.clientHeight, ready: v.dataset.ready, away: v.dataset.away, overflow: h.style.overflow }; }), box };
    throw e;
  }
  results.mouseWheel = (await received()).slice(0, 2);
  assert.equal(away(), 0, 'the program got the wheel; herdr\'s own view did not move');
  await quit(page);

  // 6. Over a shell the wheel scrolls herdr's history; new output does not pull the reader down;
  //    typing brings the pane back to its bottom; closing puts the pane back where it was.
  run(`clear; for i in $(seq 1 300); do printf "\\033[3%dmLINE %03d 中文行\\033[0m\\n" $((i%7+1)) $i; done`);
  await until(() => visible().includes('LINE 300'), 'history printed');
  await page.waitForTimeout(500);
  await page.mouse.move(box.x + 200, box.y + 200);
  for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, -400); await sleep(60); }
  await until(() => away() > 20, 'herdr scrolled up');
  await page.locator('.live-terminal .live-latest:not(.hidden)').waitFor();
  await until(async () => !(await screenText()).includes('LINE 300'), 'the page shows the scrolled view');
  results.scrolledAway = away();
  await shot('06-scrolled');
  run('echo NEW_WHILE_AWAY');
  await sleep(800);
  assert.ok(away() > 20, 'new output keeps the reader where he is');
  // A fling of wheel turns must not queue up in front of the next key.
  for (let i = 0; i < 40; i++) await page.mouse.wheel(0, -100);
  const pressed = Date.now();
  await page.keyboard.press('ArrowDown');
  await until(() => away() === 0, 'a key brings the pane back down', 3000);
  results.keyAfterFlingMs = Date.now() - pressed;
  await page.locator('.live-terminal .live-latest.hidden').waitFor({ state: 'attached' });
  await until(async () => (await screenText()).includes('NEW_WHILE_AWAY'), 'the newest output is on screen again');
  for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, -400); await sleep(60); }
  await until(() => away() > 0, 'scrolled up again');
  await page.locator('.live-terminal .live-latest:not(.hidden)').click();
  await until(() => away() === 0, '回到最新 goes back to the bottom');
  await shot('06-back-at-latest');

  // 7. Drag selects, ⌘C copies, as Ghostty does over a program that did not ask for the mouse.
  run('clear; echo COPY_ME_PLEASE');
  await until(async () => (await screenText()).includes('COPY_ME_PLEASE'), 'copy line shown');
  // herdr gives the pane its scrollbar column back a moment after a clear, which redraws the screen and drops a selection.
  await sleep(2500);
  const sel = await page.locator('.live-terminal .xterm-screen').boundingBox();
  const lines = await page.evaluate(() => document.querySelector('.live-terminal .live-view').screenText().split('\n').length);
  // A cell is the screen's width over the pane's columns, read off the pane's terminal device (as the server's size.ts does).
  const shellPid = JSON.parse(herdr('pane', 'process-info', '--pane', paneId)).result.process_info.shell_pid;
  const tty = execFileSync('ps', ['-o', 'tty=', '-p', String(shellPid)], { encoding: 'utf8' }).trim();
  const cols = Number(execFileSync('stty', ['-f', `/dev/${tty}`, 'size'], { encoding: 'utf8' }).trim().split(/\s+/)[1]);
  const cellWidth = sel.width / cols;
  const cell = { h: sel.height / lines, w: cellWidth };
  const rows = (await screenText()).split('\n');
  const row = rows.findIndex(r => r.startsWith('COPY_ME_PLEASE'));
  await page.mouse.move(sel.x + cell.w * 0.2, sel.y + cell.h * (row + .5));
  await page.mouse.down(); await page.mouse.move(sel.x + cell.w * 13.8, sel.y + cell.h * (row + .5), { steps: 8 }); await page.mouse.up();
  await page.keyboard.press('Meta+KeyC');
  results.copied = await page.evaluate(() => navigator.clipboard.readText());
  assert.equal(results.copied, 'COPY_ME_PLEASE');
  await shot('07-selected');

  // 8. ⌘Esc, the ✕ and a click outside close it, and the office takes the mouse straight back.
  await page.keyboard.press('Meta+Escape');
  await until(async () => !(await isOpen()), '⌘Esc closed the window');
  results.afterClose = await page.evaluate(() => ({ enabled: window.__office.player.enabled, modal: !!document.querySelector('.backdrop, .ui-backdrop') }));
  await until(() => away() === 0, 'nothing left scrolled');
  await shot('08-closed');
  await page.waitForTimeout(400);
  await open();
  await page.locator('.live-terminal .close').click();
  await until(async () => !(await isOpen()), '✕ closed the window');
  await page.waitForTimeout(400);
  await open();
  await page.mouse.click(8, 500);
  await until(async () => !(await isOpen()), 'a click outside closed the window');

  // 9. The card's terminal: readable, on the pane's bottom left; Esc while typing goes to the pane.
  run(`clear; ${process.env.SAMPLE || 'echo sample'}; for i in $(seq 1 30); do printf "\\033[3%dmCARD %02d 中文行\\033[0m\\n" $((i%7+1)) $i; done`);
  await page.waitForTimeout(400);
  const back = await page.evaluate(id => {
    const o = window.__office, d = o.plan().byId.get(o.store.workers.get(id).deskId), b = d.rotY + Math.PI;
    o.player.pos.set(d.x + Math.sin(b) * 3.2, 0, d.z + Math.cos(b) * 3.2);
    o.player.camYaw = b; o.player.lookPitch = -.1; o.player.camDist = 5; o.player.camPitch = .3;
    return true;
  }, workerId);
  assert.ok(back);
  await page.waitForTimeout(700);
  const head = await page.evaluate(id => {
    const o = window.__office, v = o.workerViews.get(id), p = v.model.root.getWorldPosition(new v.model.root.position.constructor());
    p.y += .9; p.project(o.camera);
    const r = document.querySelector('canvas').getBoundingClientRect();
    return { x: r.left + (p.x + 1) / 2 * r.width, y: r.top + (1 - p.y) / 2 * r.height };
  }, workerId);
  await page.mouse.click(head.x, head.y);
  await page.locator('.staff-card .live-view[data-ready="true"]').waitFor();
  await page.waitForTimeout(800);
  results.card = await page.evaluate(() => ({ renderer: document.querySelector('.staff-card .live-view').dataset.renderer, cell: document.querySelector('.staff-card .xterm-screen').offsetHeight / document.querySelector('.staff-card .live-view').screenText().split('\n').length, host: [document.querySelector('.staff-card .live-host').clientWidth, document.querySelector('.staff-card .live-host').clientHeight], screen: [document.querySelector('.staff-card .xterm-screen').offsetWidth, document.querySelector('.staff-card .xterm-screen').offsetHeight], scrolledToBottom: (() => { const h = document.querySelector('.staff-card .live-host'); return h.scrollTop + h.clientHeight >= h.scrollHeight - 2; })() }));
  await shot('09-card');
  // Up first shows the rest of the screen above the box, and only then reaches into herdr's history.
  const cardBox = await page.locator('.staff-card .live-host').boundingBox();
  await page.mouse.move(cardBox.x + 300, cardBox.y + 200);
  const topBefore = await page.evaluate(() => document.querySelector('.staff-card .live-host').scrollTop);
  await page.mouse.wheel(0, -200); await sleep(300);
  results.card.boxScrolled = [topBefore, await page.evaluate(() => document.querySelector('.staff-card .live-host').scrollTop)];
  assert.ok(results.card.boxScrolled[1] < topBefore, 'the box scrolled first');
  assert.equal(away(), 0, 'herdr was not scrolled yet');
  await shot('09-card-top');
  await echoing('k');
  await page.locator('.staff-card .live-host').click();
  await page.keyboard.press('Escape');
  await until(async () => (await received()).includes("b'\\x1b[27u'"), 'Esc reached the pane from the card');
  assert.equal(await page.locator('.staff-card').count(), 1, 'the card stayed open');
  await quit(page);
  await page.keyboard.press('Meta+Escape');
  await until(async () => (await page.locator('.staff-card').count()) === 0, '⌘Esc closed the card');

  // 10. Failure path: the pane goes away while its terminal is open.
  const split = JSON.parse(herdr('pane', 'split', paneId, '--direction', 'right', '--no-focus')).result.pane.pane_id;
  herdr('pane', 'report-agent', split, '--source', 'office-parity', '--agent', 'parity2', '--state', 'idle');
  await until(() => page.evaluate(() => window.__office.store.workers.size >= 2), 'second employee arrived', 15000);
  const second = await page.evaluate(first => [...window.__office.store.workers.keys()].find(k => k !== first), workerId);
  await page.waitForTimeout(600);
  await open(second);
  herdr('pane', 'close', split);
  await page.locator('.live-terminal .live-view[data-ready="false"]').waitFor();
  results.failure = { split, status: await page.locator('.live-terminal .live-status').innerText() };
  await shot('10-pane-closed');
  await page.keyboard.press('Meta+Escape');
  assert.deepEqual(errors, []);
  results.errors = errors;
  results.sentKinds = [...new Set(sent.map(m => m.t).filter(t => t?.startsWith('live.')))];
  await writeFile(`${out}/results.json`, JSON.stringify(results, null, 2));
  console.log(JSON.stringify(results));
} catch (e) {
  if (page) await page.screenshot({ path: `${out}/failed.png` }).catch(() => {});
  await writeFile(`${out}/results.json`, JSON.stringify(results, null, 2));
  throw e;
} finally {
  await browser.close();
}
