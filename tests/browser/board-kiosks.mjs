// The north wall without the three board agents' kiosks (BOARD_KIOSKS in shared/board-kiosks.ts), in a herdr
// project floor and in the visitor office. Run against a disposable loopback office:
//   node --import tsx tests/browser/fake-herdr-office.ts <roster.json> 4794 &
//   node tests/browser/board-kiosks.mjs http://127.0.0.1:4794 herdr <evidence dir> [before|after]
//   node bin/agent-office.js visitor --port 4795 … &
//   node tests/browser/board-kiosks.mjs http://127.0.0.1:4795 visitor <evidence dir> [before|after]
// It looks at each board with the gap west of it where its kiosk stood, then (after) walks up to each board,
// presses E and expects the board's read-only list, closes it with Esc and with ✕, and presses E at the
// empty gap, where nothing opens. /boardbots is answered by the script: simulated rows, no pane is read.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';

const [base, mode, out, phase = 'after'] = process.argv.slice(2);
if (!base || !['127.0.0.1', 'localhost'].includes(new URL(base).hostname) || !['herdr', 'visitor'].includes(mode) || !out) throw new Error('Use a loopback office, herdr or visitor, and an evidence directory');
await mkdir(out, { recursive: true });

const now = new Date().toISOString();
const rows = (kind) => ({
  state: 'ok', source: 'github', from: 'acme/app', readAt: Date.now(),
  rows: kind === 'pulls'
    ? [1, 2, 3].map((n) => ({ number: 40 + n, title: `修好第 ${n} 个问题`, author: 'ada', branch: `fix/${n}`, draft: n === 3, checks: ['pass', 'fail', 'pending'][n - 1], updatedAt: now, url: `https://github.com/acme/app/pull/${40 + n}` }))
    : kind === 'issues'
      ? [1, 2, 3, 4].map((n) => ({ id: `JOS-${10 + n}`, title: `议题 ${10 + n}`, author: 'bo', labels: ['bug'], updatedAt: now, url: `https://linear.app/acme/issue/JOS-${10 + n}` }))
      : [1, 2].map((n) => ({ id: `t${n}`, title: `任务 ${n}`, stage: 'working', workerId: '', updatedAt: now })),
});

const browser = await chromium.launch({ headless: true, args: ['--force-device-scale-factor=2', '--window-size=1440,900'], channel: 'chromium' });
const errors = [];
const report = { mode, phase, boards: {} };
try {
  const context = await browser.newContext({ viewport: null, locale: 'zh-CN' });
  await context.addInitScript(() => {
    localStorage.setItem('agent-office.profile', JSON.stringify({ name: '验收', color: '#4f86f7', look: { skin: 2, hair: 1, style: 0 } }));
    localStorage.setItem('agent-office.settings', JSON.stringify({ muted: true, needsYouSound: 'off', notify: false }));
  });
  // The visitor office has its own demo lists; the herdr office's are simulated here.
  if (mode === 'herdr') await context.route('**/boardbots?*', (route) => route.fulfill({ json: rows(new URL(route.request().url()).searchParams.get('kind')) }));
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${base}/?tb=0`);
  await page.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'), null, { timeout: 90000 });
  const welcome = page.locator('.elevator .close');
  if (await welcome.isVisible().catch(() => false)) await welcome.click();
  // A project floor: the herdr office's demo project, or the visitor office's first floor past the lobby.
  const floor = await page.evaluate((mode) => {
    const o = window.__office;
    const f = mode === 'herdr' ? o.store.floors.find((f) => f.name === 'demo-project') : o.store.floors[1] ?? o.store.floors[0];
    return f?.id;
  }, mode);
  assert.ok(floor, 'a project floor to go to');
  if (floor !== (await page.evaluate(() => window.__office.store.floor))) {
    await page.evaluate((id) => window.__office.net.send({ t: 'floor.go', floor: id }), floor);
    await page.waitForFunction((id) => window.__office.store.floor === id, floor, { timeout: 60000 });
  }
  await page.waitForTimeout(3000);

  /** Stands at (x, z) looking at (tx, ty, tz), in first person. */
  const look = (x, z, tx, ty, tz) => page.evaluate(([x, z, tx, ty, tz]) => {
    const o = window.__office;
    const close = document.querySelector('.ui-window .ui-close, .modal .close');
    if (close) close.click();
    o.player.view = 'first';
    o.player.seat = null;
    o.player.pos.set(x, 0, z);
    o.player.camYaw = Math.atan2(x - tx, z - tz);
    o.player.lookPitch = Math.atan2(ty - 1.6, Math.hypot(x - tx, z - tz));
  }, [x, z, tx, ty, tz]);
  const BOARDS = await page.evaluate(() => Object.fromEntries(['issues', 'queue', 'pulls'].map((k) => {
    const m = window.__office.world().boardMeshes[k];
    const p = m.getWorldPosition(m.position.clone());
    return [k, { x: p.x, z: p.z }];
  })));
  const world = await page.evaluate(() => {
    const w = window.__office.world();
    return {
      stationThings: w.interactables.filter((it) => it.kind === 'station').length,
      stationDesks: [...w.desks.keys()].filter((id) => id.startsWith('station-')).length,
      plan: window.__office.plan().stations.length,
    };
  });
  report.world = world;
  if (phase === 'after') assert.deepEqual(world, { stationThings: 0, stationDesks: 0, plan: 0 }, 'no kiosk on the floor');

  for (const [n, kind] of ['issues', 'pulls', 'queue'].entries()) {
    const b = BOARDS[kind];
    // The board and the gap west of it, where its kiosk stood, from the middle of the room.
    await look(b.x - 1.6, b.z + 7.2, b.x - 1.6, 1.25, b.z);
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${out}/${mode}-${phase}-${n + 1}-${kind}.png` });
    const entry = {};
    if (phase === 'after') {
      // Walk up to the board and press E: its list opens, and Esc puts it away again.
      await look(b.x, b.z + 2.2, b.x, 2.1, b.z);
      await page.waitForTimeout(600);
      entry.hint = await page.locator('#hint').innerText();
      await page.keyboard.press('KeyE');
      await page.locator('.ui-window.botlist').waitFor({ timeout: 5000 });
      await page.waitForTimeout(1200);
      entry.window = await page.locator('.ui-window.botlist h2').innerText();
      entry.rows = await page.locator('.ui-window.botlist .bot-row').count();
      await page.screenshot({ path: `${out}/${mode}-${phase}-${n + 1}-${kind}-list.png` });
      if (n === 0) await page.locator('.ui-window.botlist .ui-close, .ui-window.botlist [aria-label="Close"], .ui-window.botlist button.close').first().click();
      else await page.keyboard.press('Escape');
      await page.locator('.ui-window.botlist').waitFor({ state: 'detached', timeout: 5000 });
      entry.closed = n === 0 ? '✕' : 'Esc';
      // The empty gap where the kiosk stood: nothing to use, so E opens nothing.
      await look(b.x - 3, b.z + 2.2, b.x - 3, 0.5, b.z + 1.2);
      await page.waitForTimeout(600);
      entry.gapHint = await page.locator('#hint').evaluate((el) => (el.classList.contains('hidden') ? '' : el.innerText));
      await page.keyboard.press('KeyE');
      await page.waitForTimeout(800);
      entry.gapOpens = await page.locator('.ui-window').count();
      assert.ok(entry.rows > 0, `${kind}: the list has rows`);
      assert.equal(entry.gapOpens, 0, `${kind}: E at the empty gap opens nothing`);
      assert.doesNotMatch(entry.gapHint, /问我|机器人/, `${kind}: no kiosk hint at the gap`);
    }
    report.boards[kind] = entry;
  }
  report.errors = errors;
  await writeFile(`${out}/${mode}-${phase}.json`, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  assert.deepEqual(errors, [], 'no page errors');
} finally {
  await browser.close();
}
