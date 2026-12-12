// Where the dispatcher machine and its letter box stood, north of the long table in front of the task queue,
// in the lobby and on a project floor of a herdr office (DISPATCHER_MACHINE in shared/dispatcher-machine.ts).
// Run against a disposable loopback office started with the letter box asked for:
//   AGENT_OFFICE_OWL=1 AGENT_OFFICE_MAILBOX=1 node --import tsx tests/browser/fake-herdr-office.ts <roster.json> 4794 &
//   node tests/browser/dispatcher-gone.mjs http://127.0.0.1:4794 <evidence dir> [before|after]
// It looks at the spot from the same place on both floors; after, it also checks nothing is there to use, E
// there opens nothing and the page is told there is no letter box.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';

const [base, out, phase = 'after'] = process.argv.slice(2);
if (!base || !['127.0.0.1', 'localhost'].includes(new URL(base).hostname) || !out) throw new Error('Use a loopback office and an evidence directory');
await mkdir(out, { recursive: true });
/** Where the machine stood (CABINET in shared/layout.ts), facing south into the room. */
const SPOT = { x: -3.9, z: -9.3 };

const browser = await chromium.launch({ headless: true, args: ['--force-device-scale-factor=2', '--window-size=1440,900'], channel: 'chromium' });
const errors = [];
const report = { phase, floors: {} };
try {
  const context = await browser.newContext({ viewport: null, locale: 'zh-CN' });
  await context.addInitScript(() => {
    localStorage.setItem('agent-office.profile', JSON.stringify({ name: '验收', color: '#4f86f7', look: { skin: 2, hair: 1, style: 0 } }));
    localStorage.setItem('agent-office.settings', JSON.stringify({ muted: true, needsYouSound: 'off', notify: false }));
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${base}/?tb=0`);
  await page.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'), null, { timeout: 90000 });
  const welcome = page.locator('.elevator .close');
  if (await welcome.isVisible().catch(() => false)) await welcome.click();
  report.features = await page.evaluate(() => window.__OFFICE_FEATURES__);
  const floors = await page.evaluate(() => window.__office.store.floors.map((f) => ({ id: f.id, name: f.name })));
  for (const f of [floors[0], floors.find((x) => x.name === 'demo-project')].filter(Boolean)) {
    await page.evaluate((id) => window.__office.net.send({ t: 'floor.go', floor: id }), f.id);
    await page.waitForFunction((id) => window.__office.store.floor === id, f.id, { timeout: 60000 });
    await page.waitForTimeout(2500);
    const look = (x, z, tx, ty, tz) => page.evaluate(([x, z, tx, ty, tz]) => {
      const o = window.__office;
      o.player.view = 'first';
      o.player.pos.set(x, 0, z);
      o.player.camYaw = Math.atan2(x - tx, z - tz);
      o.player.lookPitch = Math.atan2(ty - 1.6, Math.hypot(x - tx, z - tz));
    }, [x, z, tx, ty, tz]);
    // From the long table's side of the info band, the spot and the boards behind it.
    await look(SPOT.x + 1.2, SPOT.z + 5.5, SPOT.x, 1.0, SPOT.z);
    await page.waitForTimeout(1500);
    const name = f.name === 'demo-project' ? 'project' : 'lobby';
    await page.screenshot({ path: `${out}/dispatcher-${phase}-${name}.png` });
    const seen = await page.evaluate(() => {
      const o = window.__office;
      return { cabinet: !!o.office.cabinet?.group.parent, things: o.office.interactables.filter((it) => it.kind === 'mailbox' && !it.off).length };
    });
    const entry = { ...seen };
    if (phase === 'after') {
      // Up to where you stood to use it, and E: nothing there.
      await look(SPOT.x, SPOT.z + 1.2, SPOT.x, 1.0, SPOT.z);
      await page.waitForTimeout(600);
      entry.hint = await page.locator('#hint').evaluate((el) => (el.classList.contains('hidden') ? '' : el.innerText));
      await page.keyboard.press('KeyE');
      await page.waitForTimeout(800);
      entry.opens = await page.locator('.ui-window').count();
      assert.deepEqual(seen, { cabinet: false, things: 0 }, `${name}: nothing stands there`);
      assert.equal(entry.opens, 0, `${name}: E opens nothing`);
      assert.doesNotMatch(entry.hint, /BLOCKFALL|派活|信/, `${name}: no hint for the machine or the letter box`);
    }
    report.floors[name] = entry;
  }
  // The route itself is checked in tests/dispatcher-machine.test.ts (routesFor); here, what the page is told.
  if (phase === 'after') assert.equal(report.features.mailbox, false, 'the page is told there is no letter box');
  report.errors = errors;
  await writeFile(`${out}/dispatcher-${phase}.json`, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  assert.deepEqual(errors, [], 'no page errors');
} finally {
  await browser.close();
}
