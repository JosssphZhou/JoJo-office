// Screenshots of the text and signs drawn in the 3D scene (name tags, task cards, pet tags, desk signs, screens),
// and a check that none of it is an emoji. Run against a disposable loopback office:
//   OFFICE_TEST_PASSWORD=... node tests/browser/scene-text.mjs http://127.0.0.1:4719 <output dir> [zh-CN|en] [light|dark]
// The workers are synthetic: they are put in the browser's store and never spawn an agent or touch a project.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';

const [base, output, locale = 'zh-CN', scheme = 'light'] = process.argv.slice(2);
if (!base || !output || !process.env.OFFICE_TEST_PASSWORD || !['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('Provide a disposable loopback office, an output directory and OFFICE_TEST_PASSWORD');
await mkdir(output, { recursive: true });

// Every string the scene draws as text, collected from the canvas itself, so a sign that still draws an emoji shows up here.
const EMOJI = /[\p{Extended_Pictographic}\u{FE0F}\u{1F1E6}-\u{1F1FF}]/u;
// The pieces of the games on the boss's monitor (minesweeper's mine, clock and face, a card's suit) are the games' own pictures,
// and a sleeping or purring pet's bubble is its expression.
const GAME = /^(💣|⏱|🙂|[♠♥♦♣]|💤$|💗$|❤️$)/u;
// Placed by hand: a spot to stand, which way to look, and how far down.
const SHOTS = JSON.parse(process.env.SCENE_SHOTS ?? 'null') ?? [
  { name: 'desks-near', x: -8.4, z: -0.4, at: [-8.4, 1.4, -3.5] },
  { name: 'desks-far', x: -8.4, z: 6, at: [-8.4, 1.0, -3.5] },
  { name: 'desks-side', x: -2, z: -1.5, at: [-9, 1.0, -3.5] },
  { name: 'elevator-sign', x: 8.5, z: -6, at: [8.5, 2.7, -12.5] },
  { name: 'boards', x: -7.8, z: -6, at: [-7.8, 1.8, -11.7] },
  { name: 'gong', x: 12, z: -7.15, at: [12, 1.8, -12.65] },
  { name: 'whiteboard', x: 8.5, z: -3, at: [5.4, 1.4, -5.4] },
  { name: 'tv', x: 10, z: 0, at: [17.9, 2.2, 0] },
  { name: 'jukebox-cabinet', x: 13, z: 6.2, at: [17.6, 1.4, 6.2] },
  { name: 'machine', x: -12, z: -6, at: [-18, 2.2, -6] },
  { name: 'bookshelf', x: -6.5, z: 6, at: [-6.5, 1.6, 12.8] },
  { name: 'meeting-room', x: 12, z: 6, at: [13.7, 3, 10.5] },
  { name: 'cat', follow: 'cat', pitch: -0.1 },
  { name: 'dog', follow: 'dog', pitch: -0.1 },
];

const browser = await chromium.launch({ headless: true, ...(process.env.OFFICE_BROWSER ? { executablePath: process.env.OFFICE_BROWSER } : { channel: 'chromium' }) });
const errors = [];
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, locale, colorScheme: scheme });
  await context.request.post(`${base}/api/login`, { data: { password: process.env.OFFICE_TEST_PASSWORD } });
  await context.addInitScript(() => {
    localStorage.setItem('agent-office.profile', JSON.stringify({ name: 'Demo Boss', color: '#4f86f7', look: { skin: 2, hair: 1, style: 0 } }));
    localStorage.setItem('agent-office.settings', JSON.stringify({ muted: true, needsYouSound: 'off', notify: false, view: 'first' }));
    window.__sceneText = [];
    const fill = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (text, ...rest) {
      window.__sceneText.push(String(text));
      return fill.call(this, text, ...rest);
    };
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${base}/?tb=0`);
  await page.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'), null, { timeout: 60000 });
  const welcome = page.locator('.elevator .close');
  if (await welcome.isVisible()) await welcome.click();
  await page.evaluate(() => {
    const o = window.__office;
    const desks = [...o.office.desks.values()].filter((d) => !d.def.station && d.def.id.startsWith('desk-')).slice(0, 8);
    const rows = [
      ['Atlas', 'working', { name: 'Fix the login bug', summary: 'Reading the session code' }],
      ['Birch', 'needs_input', { name: 'Add dark mode', summary: 'Which palette should it use?' }],
      ['Cedar', 'done', { name: 'Update the README', summary: 'Changes are ready to review' }],
      ['Dune', 'idle', { name: 'Review the PR', summary: 'Waiting for the next task' }],
      ['Ember', 'working', { name: 'Speed up the build', summary: 'Profiling the bundle' }],
      ['Flint', 'offline', { name: 'Old task', summary: 'Asleep' }],
      ['Grove', 'working', { name: 'Ship the release', summary: 'Opening the pull request' }],
      ['Heron', 'working', { name: 'Tidy the tests', summary: 'Worktree went missing' }],
    ];
    rows.forEach(([name, status, task], i) => {
      const id = `fixture-${i}`;
      o.store.workers.set(id, { id, kind: 'agent', provider: 'claude', deskId: desks[i].def.id, name, color: '#4f86f7', status, acked: false, createdBy: 'fixture', createdAt: Date.now(), cols: 80, rows: 24, viewers: [], viewerIds: [], action: 'edit', task, lost: i === 7 });
    });
    o.store.emit('workers');
  });
  await page.waitForFunction(() => window.__office.workerViews.size >= 8);
  await page.evaluate(() => {
    const v = window.__office.workerViews;
    v.get('fixture-2')?.model.setPr({ state: 'open', number: 42 });
    v.get('fixture-6')?.model.setPr({ state: 'merged', number: 57 });
  });
  const results = [];
  for (const s of SHOTS) {
    await page.evaluate((s) => {
      const o = window.__office;
      o.player.view = 'first';
      if (s.follow) {
        // A pet wanders, so stand two meters from wherever it is and face it.
        const at = o[s.follow].root.position;
        o.player.pos.set(at.x - 1.6, 0, at.z - 1.6);
        o.player.camYaw = Math.atan2(o.player.pos.x - at.x, o.player.pos.z - at.z);
      } else {
        o.player.pos.set(s.x, 0, s.z);
        // `at` is a point to look at; without it, `yaw` says which way.
        o.player.camYaw = s.at ? Math.atan2(s.x - s.at[0], s.z - s.at[2]) : s.yaw;
        if (s.at) s.pitch = Math.atan2(s.at[1] - 1.6, Math.hypot(s.at[0] - s.x, s.at[2] - s.z));
      }
      o.player.lookPitch = s.pitch ?? 0;
    }, s);
    await page.waitForTimeout(1200);
    await page.screenshot({ path: `${output}/${locale}-${scheme}-${s.name}.png`, animations: 'disabled' });
    results.push(s.name);
  }
  const drawn = await page.evaluate(() => [...new Set(window.__sceneText)]);
  const emoji = drawn.filter((t) => EMOJI.test(t) && !GAME.test(t));
  await writeFile(`${output}/${locale}-${scheme}-drawn-text.json`, JSON.stringify({ shots: results, emoji, drawn }, null, 2));
  console.log(JSON.stringify({ shots: results, emoji, errors }));
  assert.deepEqual(errors, []);
  if (process.env.SCENE_ALLOW_EMOJI !== '1') assert.deepEqual(emoji, [], 'the scene still draws emoji');
} finally {
  await browser.close();
}
