// The staff card is the terminal and nothing else: a click on an employee, and E at the owl (the main
// conversation's card), each open a card with the wooden title bar, the live terminal filling the rest, and
// 在 herdr 中打开 under it. No workspace, tab, model, task, 「未上报」 or 「终端」 heading above the terminal.
// Also checked: the terminal opens as big as the pane fits in the card (at least the card's default font unless its width needs less), shows the pane at its own
// columns and rows with its long lines intact, shows when the keyboard is in it, and ✕ and Esc close the card
// straight back into mouse-look.
//
// Against an isolated office and herdr session only, never 4610 and never the boss's session:
//   herdr --session <test> …                      # tab 主对话 (w1:p1) and another tab (w1:p2), both reported as agents
//   HERDR_BIN_PATH=<wrapper adding --session <test>> AGENT_OFFICE_OWL=1 node bin/agent-office.js --source herdr --port <port> --home <temp>
//   OFFICE_TEST_SESSION=<test> node tests/browser/staffcard-terminal-only.mjs http://127.0.0.1:<port> <evidence folder> [label]
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const [base, out, label = 'after'] = process.argv.slice(2);
const session = process.env.OFFICE_TEST_SESSION;
const url = base ? new URL(base) : null;
if (!url || url.hostname !== '127.0.0.1' || url.port === '4610' || !out || !session || /^(default|boss)/.test(session)) throw new Error('Use 127.0.0.1 (not 4610), OFFICE_TEST_SESSION naming a test session, and an evidence folder');
await mkdir(out, { recursive: true });
const herdr = (...args) => execFileSync('herdr', ['--session', session, ...args], { encoding: 'utf8', env: Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('HERDR_'))) });
const visible = (pane) => herdr('pane', 'read', pane, '--source', 'visible').split('\n').map((l) => l.trimEnd());
const VIEWPORTS = (process.env.VIEWPORTS ?? '1440x900,1100x800').split(',').map((v) => v.split('x').map(Number));
/** Every pane's terminal is drawn at this (live-terminal/theme.ts FONT_SIZE), smaller only when its columns don't fit. */
const FONT = 24;
const results = [];
/** Whether the mouse was looking around before each E (see openOwlCard). */
const lockedBeforeE = [];
const failures = [];
const check = (ok, what) => { if (!ok) failures.push(what); };

// A real 2x screen, not Chromium's device emulation (which draws the terminal's canvas at 1x): a browser per window size, its window 87px taller than the page for the headless browser's own bar.
let browser;
try {
  for (const [width, height] of VIEWPORTS) {
    browser = await chromium.launch({ headless: true, channel: 'chromium', args: ['--force-device-scale-factor=2', `--window-size=${width},${height + 87}`, '--use-angle=metal', '--enable-gpu'] });
    const context = await browser.newContext({ viewport: null });
    await context.addInitScript(() => {
      localStorage.setItem('agent-office.profile', JSON.stringify({ name: 'Demo Boss', color: '#4f86f7', look: { skin: 2, hair: 1, style: 0 } }));
      localStorage.setItem('agent-office.settings', JSON.stringify({ muted: true, notify: false, view: 'first', language: 'zh-CN' }));
    });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(base + '/');
    await page.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading') && window.__office.store.owl, null, { timeout: 90000 });
    await page.waitForTimeout(1500);
    await page.evaluate(() => window.__office.sky.show({ hour: 11, weather: 'clear' }));
    const screen = await page.evaluate(() => ({ w: innerWidth, h: innerHeight, dpr: devicePixelRatio }));
    check(screen.w === width && screen.h === height && screen.dpr === 2, `${width}x${height}: the window is ${JSON.stringify(screen)}`);
    const frames = (n = 8) => page.evaluate((n) => new Promise((r) => { let i = 0; const f = () => (++i >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);

    /** What the open card holds, measured in the page. */
    const look = () => page.evaluate(() => {
      const card = document.querySelector('.staff-card');
      if (!card) return null;
      const box = (el) => { const r = el?.getBoundingClientRect(); return r ? { x: r.x, y: r.y, w: r.width, h: r.height } : null; };
      const body = card.querySelector('.body');
      const term = card.querySelector('.staff-term');
      const view = card.querySelector('.live-view');
      const header = card.querySelector('header');
      const footer = card.querySelector('footer');
      const shown = (el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
      const bodyKids = body ? [...body.children].filter(shown).map((el) => el.className) : [];
      const xterm = view?.querySelector('.xterm');
      const rows = view?.querySelector('.xterm-screen');
      return {
        card: box(card), body: box(body), term: box(term), header: box(header), footer: box(footer),
        // Everything the card says outside the terminal and the employee's own name.
        text: (() => { const c = card.cloneNode(true); c.querySelectorAll('.staff-term, header h2, .hidden').forEach((el) => el.remove()); return c.textContent.replace(/\s+/g, ' ').trim(); })(),
        headerText: header?.innerText.replace(/\s+/g, ' ') ?? '',
        footerButtons: footer ? [...footer.querySelectorAll('button')].filter(shown).map((b) => b.textContent.trim()) : [],
        bodyKids,
        hasWhere: shown(card.querySelector('.staff-where')), hasFacts: shown(card.querySelector('.staff-facts')), hasBar: shown(card.querySelector('.staff-termbar')),
        font: xterm ? parseFloat(getComputedStyle(xterm.querySelector('.xterm-helper-textarea') ?? xterm).fontSize) : 0,
        fontOption: view?.dataset.font ? Number(view.dataset.font) : null,
        screen: view?.screenText?.() ?? '',
        screenBox: box(rows),
        ready: view?.dataset.ready === 'true',
        focused: !!term && term.contains(document.activeElement),
        focusRing: term ? getComputedStyle(term).outlineStyle + ' ' + getComputedStyle(term).boxShadow : '',
      };
    });
    const forbidden = ['工作区：', '标签页：', '在用模型', '模型', '任务', '未上报', '终端'];
    const verify = (where, c, pane) => {
      check(!!c, `${where}: the card opened`);
      if (!c) return;
      for (const word of forbidden) check(!c.text.includes(word), `${where}: no 「${word}」 on the card outside the terminal (${c.text.slice(0, 120)})`);
      check(!c.hasWhere && !c.hasFacts && !c.hasBar, `${where}: no workspace line, facts or terminal heading`);
      check(c.bodyKids.length === 1 && /staff-term/.test(c.bodyKids[0]), `${where}: the card's body holds only the terminal (${c.bodyKids.join(', ')})`);
      check(c.term && c.body && c.term.h >= c.body.h - 24 && c.term.w >= c.body.w - 24, `${where}: the terminal fills the card's body, inside its 10px edge (${JSON.stringify({ term: c.term, body: c.body })})`);
      check(c.footerButtons.length === 1 && c.footerButtons[0] === '在 herdr 中打开', `${where}: one 在 herdr 中打开 under it (${c.footerButtons.join(', ')})`);
      // As big as the whole pane fits in the card, up to 32; at the card's default size, or below it only when its width needs that (the screen then spans most of the card: a size up adds a device pixel to every column).
      check(c.fontOption !== null && c.fontOption >= 12 && c.fontOption <= 32 && (c.fontOption >= FONT || (!!c.term && !!c.screenBox && c.screenBox.w >= c.term.w * 0.85)), `${where}: the terminal opens at ${FONT}, less only when its width needs it (${c.fontOption})`);
      // The pane at its own size: the page's screen is the pane's, line for line, long lines whole.
      const pageLines = c.screen.split('\n').map((l) => l.trimEnd());
      const paneLines = visible(pane);
      const longest = paneLines.reduce((a, b) => (b.length > a.length ? b : a), '');
      check(pageLines.some((l) => l === longest), `${where}: the longest line comes through whole (${longest.slice(0, 40)}…)`);
    };

    const shot = (name) => page.screenshot({ path: `${out}/${label}-${name}-${width}x${height}.png` });
    const cardClosed = () => page.waitForFunction(() => !document.querySelector('.staff-card'));
    /** Back in the game with the mouse looking around: the controls back and the pointer captured, as in first person. */
    const backToMouseLook = () => page.waitForFunction(() => !!document.pointerLockElement && window.__office.player.enabled, null, { timeout: 4000 }).then(() => true, () => false)
      .then(async (ok) => ({ ok, ...(await page.evaluate(() => ({ locked: !!document.pointerLockElement, enabled: !!window.__office.player.enabled, view: window.__office.player.view }))) }));
    /** Takes the mouse the way a click on the scene does, somewhere with nobody in it. */
    const lockMouse = async () => {
      const at = await page.evaluate(([x, y]) => { const el = document.elementFromPoint(x, y); return `${el?.tagName}.${el?.className}`; }, [width / 2, height * 0.12]);
      if (!at.startsWith('CANVAS')) console.log('lockMouse clicks on', at);
      // Chromium turns down a lock asked for too soon after the last one ended, so it is asked again a moment later.
      for (let i = 0; i < 3; i++) {
        await page.mouse.click(width / 2, height * 0.12);
        // The click is the user's gesture; if the scene's own click handler let it pass (a hint was being drawn), the player asks with it.
        await page.evaluate(() => { if (!document.pointerLockElement) window.__office.player.lock(); });
        if (await page.waitForFunction(() => !!document.pointerLockElement, null, { timeout: 1500 }).then(() => true, () => false)) return true;
        await page.waitForTimeout(1200);
      }
      return false;
    };

    // 1. A click on the employee (not the main conversation) opens his card, seen from behind him in third person.
    const employee = await page.evaluate(() => [...window.__office.store.workers.values()].find((w) => w.createdBy === 'herdr' && w.id !== window.__office.store.owl?.workerId)?.id);
    assert.ok(employee, 'the test session has an employee besides the main conversation');
    await page.evaluate((id) => { const o = window.__office; const f = o.store.floors.find((x) => x.workers > 0 && o.store.workers.get(id)?.floor === x.id) ?? o.store.floors.find((x) => x.workers > 0); if (f && o.store.floor !== f.id) o.switchFloor(f.id); }, employee);
    await page.waitForFunction((id) => window.__office.workerViews.has(id), employee, { timeout: 30000 });
    await page.waitForTimeout(2000);
    await page.evaluate((id) => {
      const o = window.__office, p = o.player, v = o.workerViews.get(id);
      const at = v.model.root.getWorldPosition(p.pos.clone());
      p.setView?.('third'); p.stand(); p.pos.set(at.x, 0, at.z + 3); p.camYaw = 0; p.camPitch = 0.25; p.camDist = 5; p.updateCamera(true);
    }, employee);
    await frames(20);
    for (const dy of [0.7, 1.3, 1.0, 1.6]) {
      const p = await page.evaluate(([id, dy]) => { const o = window.__office; const v = o.workerViews.get(id); const at = v.model.root.getWorldPosition(o.player.pos.clone()); at.y += dy; o.camera.updateMatrixWorld(); at.project(o.camera); return { x: (at.x + 1) * innerWidth / 2, y: (1 - at.y) * innerHeight / 2 }; }, [employee, dy]);
      await page.mouse.click(p.x, p.y);
      if (await page.locator('.staff-card').waitFor({ timeout: 2000 }).then(() => true, () => false)) break;
      // The laptop's terminal opened instead: its ✕ closes it.
      await page.locator('.close:visible').first().click().catch(() => {});
      await page.waitForTimeout(400);
    }
    await page.locator('.staff-card .live-view[data-ready="true"]').waitFor().catch(async (e) => { await page.screenshot({ path: `${out}/${label}-failed-${width}x${height}.png` }); throw e; });
    await page.waitForTimeout(1200);
    const pane = await page.evaluate((id) => window.__office.store.workers.get(id)?.paneId, employee) ?? process.env.OFFICE_TEST_PANE ?? 'w1:p2';
    const staff = await look();
    await shot('员工卡片');
    verify(`${width}x${height} staff card`, staff, pane);
    // The keyboard goes in with a click on the terminal, and the card shows it.
    await page.locator('.staff-card .live-host').click();
    await page.waitForTimeout(300);
    const typing = await look();
    await shot('员工卡片-终端获得焦点');
    check(typing.focused, `${width}x${height}: a click puts the keyboard in the terminal`);
    check(typing.focusRing !== staff.focusRing, `${width}x${height}: the terminal looks focused (${staff.focusRing} → ${typing.focusRing})`);
    await page.locator('.staff-card .close').click();
    await cardClosed();
    await page.waitForFunction(() => document.activeElement?.tagName === 'CANVAS', null, { timeout: 2000 }).catch(() => {});
    const thirdBack = await page.evaluate(() => ({ enabled: !!window.__office.player.enabled, focus: document.activeElement?.tagName }));
    check(thirdBack.enabled && thirdBack.focus === 'CANVAS', `${width}x${height}: ✕ gives the game the controls back (${JSON.stringify(thirdBack)})`);

    // 2. The main conversation's card, by E at the owl, looking around with the mouse in first person:
    //    once closed by ✕ and once by Esc, each straight back to mouse-look.
    const owlFloor = await page.evaluate(() => window.__office.store.owl?.floor);
    if (owlFloor) await page.evaluate((f) => { const o = window.__office; if (o.store.floor !== f) o.switchFloor(f); }, owlFloor);
    await page.waitForFunction(() => !!window.__owl?.model?.root?.parent, null, { timeout: 30000 });
    await frames(20);
    const H = await page.evaluate(() => { const r = window.__owl.model.root.getWorldPosition(window.__office.player.pos.clone()); return { x: r.x, y: r.y, z: r.z }; });
    /** On the loft beside the perch (as tests/browser/owl-press-e.mjs stands), looking straight at the owl. */
    const byPerch = async () => {
      await page.evaluate(({ x, z }) => { const pl = window.__office.player; pl.setView?.('first'); pl.stand?.(); pl.clearKeys?.(); pl.pos.set(x - 0.7, 3.02, z + 0.9); pl.vy = 0; }, H);
      for (let i = 0; i < 2; i++) {
        await frames(10);
        await page.evaluate(({ x, y, z }) => {
          const o = window.__office, pl = o.player, c = o.camera.getWorldPosition(pl.pos.clone());
          const dx = x - c.x, dy = y + 0.25 - c.y, dz = z - c.z;
          pl.camYaw = Math.atan2(-dx, -dz); pl.lookPitch = Math.atan2(dy, Math.hypot(dx, dz));
        }, H);
      }
    };
    const openOwlCard = async () => {
      await byPerch();
      await frames(20);
      // Headless Chromium sometimes turns down this first lock (the pointer was never captured on this page before);
      // it is noted, not failed: what is checked is that closing the card takes the mouse back.
      if (!(await page.evaluate(() => !!document.pointerLockElement))) lockedBeforeE.push(await lockMouse());
      await page.keyboard.press('KeyE');
      const byE = await page.locator('.staff-card').waitFor({ timeout: 4000 }).then(() => true, () => false);
      check(byE, `${width}x${height}: E at the owl opens the main conversation's card`);
      if (!byE) {
        await page.screenshot({ path: `${out}/${label}-owl-failed-${width}x${height}.png` });
        // A click on the owl opens the same card (features/owl), so the card can still be looked at.
        await page.evaluate(() => window.__office.player.unlock());
        const p = await page.evaluate(() => { const o = window.__office; const at = window.__owl.model.root.getWorldPosition(o.player.pos.clone()); o.camera.updateMatrixWorld(); at.project(o.camera); return { x: (at.x + 1) * innerWidth / 2, y: (1 - at.y) * innerHeight / 2 }; });
        await page.mouse.click(p.x, p.y);
        await page.locator('.staff-card').waitFor();
      }
      await page.locator('.staff-card .live-view[data-ready="true"]').waitFor();
      await page.waitForTimeout(1200);
    };
    await openOwlCard();
    const owlCard = await look();
    await shot('信鸮主对话卡片');
    verify(`${width}x${height} owl card`, owlCard, 'w1:p1');
    await page.locator('.staff-card .close').click();
    await cardClosed();
    const afterX = await backToMouseLook();
    check(afterX.ok, `${width}x${height}: ✕ goes straight back to mouse-look (${JSON.stringify(afterX)})`);
    // Chromium refuses a pointer lock asked for too soon after the last one was let go.
    await page.waitForTimeout(1500);
    await openOwlCard();
    await page.keyboard.press('Escape');
    await cardClosed();
    const afterEsc = await backToMouseLook();
    check(afterEsc.ok, `${width}x${height}: Esc goes straight back to mouse-look (${JSON.stringify(afterEsc)})`);

    check(!errors.length, `${width}x${height}: no page errors (${errors.join('; ')})`);
    results.push({ viewport: `${width}x${height}`, staff, typing: { focused: typing.focused, focusRing: typing.focusRing }, thirdBack, owlCard, afterX, afterEsc, errors });
    await browser.close();
  }
} finally {
  await browser?.close();
}
await writeFile(`${out}/${label}-results.json`, JSON.stringify({ results, failures, lockedBeforeE }, null, 2));
for (const f of failures) console.log('FAIL', f);
console.log(failures.length ? `${failures.length} failing` : 'pass');
process.exit(failures.length ? 1 : 0);
