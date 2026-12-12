// The meeting room, from the page, against an office that watches herdr and has its task folders named
// (AGENT_OFFICE_TASK_ROOTS with AGENT_OFFICE_DISPATCH_BOOK or AGENT_OFFICE_DISPATCH_INBOX). Read-only: it
// opens windows, files and a terminal, and nothing is typed into a pane: whatever the page would send
// that types, focuses or calls is held back in the page before it reaches the office, and reported. It
// needs a floor with a review at its table; replay one with AGENT_OFFICE_MEETING_AS_OF when none is on.
//   node tests/browser/meeting-room.mjs http://127.0.0.1:4716 /tmp/meeting-room-evidence
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
const [base, out] = process.argv.slice(2);
if (!base || !out || !['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('Give a local office and a folder for the screenshots');
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true, ...(process.env.OFFICE_BROWSER ? { executablePath: process.env.OFFICE_BROWSER } : { channel: 'chromium' }) });
const errors = [];
const sent = new Set();
const held = [];
const steps = [];
/** What would type into a pane, focus it, or call a meeting. */
const WRITES = ['desk.reply', 'desk.jump', 'live.input', 'live.image', 'meeting.start', 'meeting.stop', 'meeting.clear', 'worker.prompt', 'term.input'];
const open = async (url) => {
  const context = await browser.newContext({ locale: 'zh-CN', viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  await context.addInitScript(() => {
    localStorage.setItem('agent-office.profile', JSON.stringify({ name: 'Browser check', color: '#4f86f7', look: { skin: 2, hair: 1, style: 0 } }));
    const s = JSON.parse(localStorage.getItem('agent-office.settings') ?? '{}');
    localStorage.setItem('agent-office.settings', JSON.stringify({ ...s, muted: true, needsYouSound: 'off', notify: false }));
  });
  // The panes are real: a message that would write to one never leaves the page.
  await context.addInitScript((writes) => {
    const send = WebSocket.prototype.send;
    window.__held = [];
    WebSocket.prototype.send = function (data) {
      try {
        const t = JSON.parse(data).t;
        if (writes.includes(t)) return void window.__held.push(t);
      } catch { /* not the office's */ }
      return send.call(this, data);
    };
  }, WRITES);
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('websocket', (ws) => ws.on('framesent', (f) => { try { sent.add(JSON.parse(String(f.payload)).t); } catch { /* not ours */ } }));
  await page.goto(url);
  await page.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'), null, { timeout: 60000 });
  return page;
};
try {
  // Which floor has a review at its table.
  let page = await open(`${base}/`);
  await page.waitForFunction(() => window.__meetingRoom?.state().on);
  const room = await page.evaluate(() => window.__meetingRoom.state());
  const floor = Object.keys(room.tables)[0];
  assert.ok(floor, 'no floor has a review at its table: replay one with AGENT_OFFICE_MEETING_AS_OF');
  const meeting = room.meetings.find((m) => m.id === room.tables[floor]);
  await page.evaluate((id) => localStorage.setItem('agent-office.floor', id), floor);
  await page.reload();
  await page.waitForFunction((id) => window.__office?.net.up && !document.querySelector('#loading') && window.__office.store.floor === id, floor, { timeout: 60000 });
  await page.waitForFunction(() => window.__meetingRoom?.state().on);
  // Its people are in their chairs when you arrive, not at their desks.
  const chairs = meeting.seats.filter((s) => s.chair && s.floor === floor);
  assert.ok(chairs.length > 0, 'someone has a chair');
  await page.waitForFunction((want) => want.every((s) => { const o = window.__office; const v = o.workerViews.get(s.workerId); return v && o.world().desks.get(s.chair).seatAnchor.children.includes(v.model.root); }), chairs);
  steps.push({ step: 'the people of the review at the table are sat in the meeting room', title: meeting.title, phase: meeting.phase, seats: chairs.map((s) => [s.role, s.name, s.chair]) });
  // Walk up to the table: the hint names the review, and E opens the window.
  await page.evaluate(() => { const o = window.__office; o.player.setView('third'); o.player.pos.set(12.4, 0, 8.9); o.player.camYaw = Math.PI; });
  await page.waitForFunction((title) => document.querySelector('#hint')?.textContent?.includes(title.slice(0, 8)), meeting.title);
  await page.screenshot({ animations: 'disabled', path: `${out}/1-at-the-table.png` });
  await page.keyboard.press('KeyE');
  await page.locator('.room-window').waitFor();
  assert.equal(await page.locator('.room-row[aria-current="true"] .room-row-title').textContent(), meeting.title);
  assert.ok(await page.locator('.room-window .ui-close').isVisible(), 'the window has its ✕');
  await page.screenshot({ animations: 'disabled', path: `${out}/2-window.png` });
  // A file opens to read, over the window; Esc closes only the file.
  await page.locator('.room-rounds .room-file').first().click();
  await page.locator('.room-doc .md').waitFor();
  assert.ok((await page.locator('.room-doc .md').textContent()).trim().length > 0);
  await page.screenshot({ animations: 'disabled', path: `${out}/3-file.png` });
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.room-doc') && !!document.querySelector('.room-window'));
  // Someone at the table: their staff card, then back.
  await page.locator('.room-person:not([disabled])').first().click();
  await page.locator('.staff-card').waitFor();
  await page.screenshot({ animations: 'disabled', path: `${out}/4-staff-card.png` });
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.staff-card') && !!document.querySelector('.room-window'));
  // The whole building's reviews, then close by the ✕: no window left.
  await page.locator('.room-scope .ui-chip').nth(1).click();
  assert.ok((await page.locator('.room-row').count()) >= 1);
  await page.locator('.room-window .ui-close').click();
  await page.waitForFunction(() => !document.querySelector('.ui-backdrop, .backdrop'));
  // A file can't be asked for by a path, and a token that isn't in the room's list is refused.
  const refused = await page.evaluate(async () => Promise.all(['not-a-token', '../../etc/passwd', '/etc/passwd'].map(async (t) => (await fetch(`/meetings/doc?${new URLSearchParams({ t })}`)).status)));
  assert.deepEqual(refused, [409, 409, 409]);
  steps.push({ step: 'E at the table opens the window; a file, a staff card and the building list open from it; a bad token is refused', refused });
  // Someone's terminal, from the window, which makes way for it; Esc closes it and leaves nothing open.
  await page.keyboard.press('KeyE');
  await page.locator('.room-window').waitFor();
  const who = await page.locator('.room-people li:has(.ui-btn:not([disabled])) .room-name').first().textContent();
  await page.locator('.room-people .ui-btn:not([disabled])').first().click();
  await page.locator('.live-terminal').waitFor();
  await page.waitForFunction(() => !document.querySelector('.room-window'));
  const live = await page.locator('.live-terminal .live-view[data-ready="true"]').waitFor().then(() => true, () => false);
  await page.screenshot({ animations: 'disabled', path: `${out}/5-terminal.png` });
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.ui-backdrop, .backdrop'));
  held.push(...(await page.evaluate(() => window.__held)));
  steps.push({ step: 'the Terminal button opens that person\'s terminal in place of the window, and Esc closes it', who, live });
  await page.context().close();

  // The overview can't see the room: nobody is moved, and the card in the corner opens the same window.
  page = await open(`${base}/?overview&floor=${floor}`);
  await page.locator('.room-card:not(.hidden)').waitFor();
  assert.ok((await page.locator('.room-card-title').textContent()).includes(meeting.title.slice(0, 8)));
  const atDesks = await page.evaluate(() => { const o = window.__office; return [...o.workerViews].every(([id, v]) => o.world().desks.get(o.store.workers.get(id).deskId).seatAnchor.children.includes(v.model.root)); });
  assert.ok(atDesks, 'in the overview everyone stays at their desk');
  await page.screenshot({ animations: 'disabled', path: `${out}/6-overview.png` });
  await page.locator('.room-card').click();
  await page.locator('.room-window').waitFor();
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.room-window'));
  held.push(...(await page.evaluate(() => window.__held)));
  steps.push({ step: 'in the overview the card says what is on and opens the window' });

  // Nothing was typed into a pane, focused, or called: only what a visitor's page sends anyway. The one
  // thing the page may have tried is the open terminal answering the program in the pane (a typing
  // terminal does), and that was held back.
  for (const t of WRITES) assert.ok(!sent.has(t), `the page sent ${t}`);
  assert.deepEqual([...new Set(held)].filter((t) => t !== 'live.input'), [], 'the room itself tried to write to a pane');
  assert.deepEqual(errors, []);
  steps.push({ step: 'nothing was sent to a pane', sent: [...sent].sort(), held: [...new Set(held)] });
} finally {
  await writeFile(`${out}/meeting-room.json`, JSON.stringify({ base, steps, errors }, null, 2));
  await browser.close();
}
console.log(JSON.stringify(steps, null, 2));
