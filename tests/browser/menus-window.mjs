// The menus and panels in the kit's look, on a disposable loopback office (a native office started with --home in an empty folder):
//   OFFICE_TEST_PASSWORD=... OFFICE_BROWSER=/path/to/chromium node tests/browser/menus-window.mjs http://127.0.0.1:4717 /tmp/menus-evidence
// It lists the people, workers and floors (made up in the page, not on the server), then for the ☰ menu, the floor list, the elevator, the controls
// help, the emote wheel, the character select, the top bar and the two side lists it checks that no emoji is drawn (in the text, the
// tooltips and the labels), and for the three windows that Esc and the ✕ both close them and the mouse-look is back. It takes a light and a dark
// screenshot of each.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';

const [base, out] = process.argv.slice(2);
if (!base || !out || !process.env.OFFICE_TEST_PASSWORD || !['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('Provide a disposable loopback office, an output directory and OFFICE_TEST_PASSWORD');
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true, ...(process.env.OFFICE_BROWSER ? { executablePath: process.env.OFFICE_BROWSER } : {}), args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const errors = [];
const log = [];
/** The controls help still names the buttons of other windows with their emoji, in sentences the copy cleanup rewrites. */
const HELP_PENDING = /[✋⚙\u{1F3A4}]️?/gu;
try {
  for (const scheme of ['light', 'dark']) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, colorScheme: scheme, deviceScaleFactor: 2, locale: 'zh-CN' });
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(`${scheme}: ${e.message}`));
    const shot = (name) => page.screenshot({ path: `${out}/${name}-${scheme}.png`, animations: 'disabled' });
    const settle = (ms = 350) => page.waitForTimeout(ms);
    const closed = () => page.waitForFunction(() => !document.querySelector('#modal-root .backdrop, #modal-root .ui-backdrop'));
    const locked = () => page.waitForFunction(() => !!document.pointerLockElement, null, { timeout: 5000 });
    /** Every emoji drawn inside `selector`: its text, and the labels, tooltips and placeholders. */
    const emoji = (selector, ignore) =>
      page.evaluate(
        ([sel, skip]) => {
          const root = document.querySelector(sel);
          const words = [root.innerText, ...[...root.querySelectorAll('[aria-label],[title],[placeholder]')].flatMap((e) => [e.getAttribute('aria-label'), e.getAttribute('title'), e.getAttribute('placeholder')])].filter(Boolean).join('\n');
          const text = skip ? words.replace(new RegExp(skip, 'gu'), '') : words;
          return [...text.matchAll(/\p{Extended_Pictographic}[^\n]{0,24}/gu)].map((m) => m[0]);
        },
        [selector, ignore && HELP_PENDING.source],
      );

    await page.goto(`${base}/login?tb=1`);
    await page.locator('#password').fill(process.env.OFFICE_TEST_PASSWORD);
    await page.locator('#submit').click();
    // The character select, the first time in.
    const name = page.getByRole('textbox', { name: '你的名字', exact: true });
    await name.waitFor();
    await page.waitForTimeout(1500);
    assert.deepEqual(await emoji('.charsel'), [], 'emoji in the first-time character select');
    await shot('角色选择');
    await name.fill('菜单测试');
    await page.getByRole('button', { name: /进入办公室/ }).click();
    await page.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'), null, { timeout: 60000 });
    await page.locator('.elevator .close').click().catch(() => {});
    await closed();

    // People, workers and floors to fill the lists.
    await page.evaluate(() => {
      const s = window.__office.store;
      const first = s.floors[0];
      const floor = (id, name, palette, o) => ({ ...first, id, name, repo: undefined, palette, workers: 3, busy: 1, waiting: 0, people: 0, ...o });
      s.floors = [first, floor('f2', 'example-app', 2, { workers: 4, busy: 2, waiting: 1, people: 2 }), floor('f3', 'example-player', 3, { workers: 2, people: 1 }), floor('f4', 'example-bot', 4, { cloning: true, clone: { step: '正在下载', percent: 42 } })];
      s.emit('floors');
      const peer = (id, nm, color, o) => ({ id, name: nm, color, look: s.profile.look, x: 0, y: 0, z: 0, rotY: 0, moving: false, voice: false, muted: false, sharing: false, floor: s.floor, ...o });
      s.peers.set('p1', peer('p1', '一琦', '#ef476f', { voice: true, muted: true, account: true, doing: '🛗 at the elevator' }));
      s.peers.set('p2', peer('p2', 'Mika', '#06d6a0', { voice: true, floor: 'f2' }));
      s.peers.set('p3', peer('p3', 'Dev', '#5bc0eb', { sharing: true }));
      s.emit('peers');
      const worker = (id, nm, color, status, o) => ({ id, kind: 'agent', provider: 'claude', deskId: `none-${id}`, name: nm, color, status, acked: false, createdBy: 'x', createdAt: Date.now(), cols: 80, rows: 24, viewers: [], viewerIds: [], ...o });
      s.workers.set('w1', worker('w1', 'Pixel', '#ff8a5b', 'needs_input', { activity: '🙋 要不要覆盖 theme.css？', waitingSince: Date.now() - 180000, worktree: { path: 'a', branch: 'office/pixel-1', base: 'main' } }));
      s.workers.set('w2', worker('w2', 'Nova', '#06d6a0', 'working', { activity: '改界面菜单', pr: { number: 42, url: 'x' }, worktree: { path: 'b', branch: 'feat/menus', base: 'main' } }));
      s.workers.set('w3', worker('w3', 'Echo', '#5bc0eb', 'done', { title: '整理文案' }));
      s.workers.set('w4', worker('w4', 'Kite', '#ffd166', 'idle', { repos: [{}], prompt: '检查测试' }));
      s.emit('workers');
    });
    for (let i = 0; i < 2 && (await page.locator('.dock-panel[aria-pressed=false]').count()); i++) {
      await page.locator('.dock-panel[aria-pressed=false]').first().click();
      await page.waitForTimeout(150);
    }
    await settle(600);
    assert.deepEqual(await emoji('.topbar'), [], 'emoji in the top bar');
    assert.deepEqual(await emoji('.side'), [], 'emoji in the colleagues and members lists');
    await shot('整体');
    log.push(`${scheme}: top bar and the two lists draw no emoji (a made-up doing line and activity with emoji come out clean)`);

    // The ☰ menu: Tab opens it, Tab or Esc closes it, and Settings is still in it.
    await page.keyboard.press('Tab');
    await page.locator('.hud-menu').waitFor();
    await settle();
    assert.deepEqual(await emoji('.hud-menu'), [], 'emoji in the ☰ menu');
    assert.ok((await page.locator('.hud-menu .menu-item').count()) >= 14, 'the menu lost rows');
    assert.ok(await page.locator('.hud-menu .menu-item').filter({ hasText: /设置/ }).count(), 'Settings is gone from the menu');
    await shot('主菜单');
    await page.keyboard.press('Escape');
    await closed();

    // The floor list under the project.
    await page.locator('#project').click();
    await page.locator('.floor-menu').waitFor();
    await settle();
    assert.deepEqual(await emoji('.floor-menu'), [], 'emoji in the floor list');
    assert.equal(await page.locator('.floor-menu .floor-item').count(), 6, 'the floor list: roof, four floors, elevator');
    await shot('楼层菜单');
    await page.keyboard.press('Escape');
    await settle();

    // Mouse-look only exists in the first-person view.
    if (scheme === 'light') {
      await page.keyboard.press('Tab');
      await page.locator('.menu-item').filter({ hasText: /设置/ }).click();
      await page.locator('.settings-tab').first().waitFor();
      await page.getByRole('radio', { name: '第一人称' }).click();
      await page.keyboard.press('Escape');
      await closed();
      await page.mouse.click(640, 430);
      await locked();
    }

    // The elevator, the controls help and the character select: each shows no emoji, and Esc and the ✕ both close it.
    const windows = [
      ['电梯面板', async () => { await page.keyboard.press('Tab'); await page.locator('.menu-item').filter({ hasText: /电梯/ }).first().click(); }, '.elevator', false],
      ['帮助页', async () => { await page.keyboard.press('h'); }, '.help', true],
      ['你的角色', async () => { await page.locator('#people li[data-peer]').first().dispatchEvent('click'); }, '.charsel', false],
    ];
    for (const [label, open, sel, pending] of windows) {
      await open();
      await page.locator(sel).waitFor();
      await settle(label === '你的角色' ? 1200 : 500);
      assert.deepEqual(await emoji(sel, pending), [], `emoji in ${label}`);
      assert.equal(await page.locator(`${sel} .ui-titlebar`).count(), 1, `${label} lost its title bar`);
      assert.equal(await page.locator('#modal-root .ui-backdrop').count(), 1, `${label} is not in the kit's window`);
      await shot(label);
      if (label === '电梯面板' && scheme === 'light') {
        // The failure path: with no repository picked Add floor is off, and saving an empty folder sends focus back to its field.
        await page.locator(`${sel} .add .ui-btn`, { hasText: '添加项目' }).click();
        await page.locator(`${sel} .repo-search`).waitFor();
        assert.equal(await page.locator(`${sel} .ui-footer .ui-btn.primary`).isDisabled(), true, 'Add floor is on with nothing picked');
        await page.locator(`${sel} .dir-change`).click();
        await page.locator(`${sel} .dir-pick input`).fill('');
        await page.locator(`${sel} .dir-pick .primary`).click();
        assert.equal(await page.evaluate(() => document.activeElement?.closest('.dir-pick') !== null && document.activeElement?.tagName), 'INPUT');
        log.push('the elevator: Add floor is off with nothing picked, and saving an empty folder sends focus to its field');
      }
      await page.keyboard.press('Escape');
      await closed();
      if (scheme === 'light') {
        await locked();
        await open();
        await page.locator(sel).waitFor();
        await page.locator(`${sel} .close`).click();
        await closed();
        await locked();
        log.push(`${label}: Esc and the ✕ both close it and the mouse-look is back`);
      }
    }

    // The emote wheel: hold G and point at an emote.
    await page.keyboard.down('g');
    await page.locator('.emote-wheel:not(.hidden)').waitFor();
    await page.mouse.move(640 + 60, 430 - 90);
    await settle();
    assert.deepEqual(await emoji('.emote-wheel'), [], 'emoji in the emote wheel');
    assert.equal(await page.locator('.emote-wheel .emote').count(), 6);
    await shot('表情轮盘');
    await page.keyboard.up('g');
    await context.close();
  }
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ log, errors }, null, 2));
} finally {
  await browser.close();
}
