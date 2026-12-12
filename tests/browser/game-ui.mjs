// The game look, from the page: a herdr office with simulated employees (tests/browser/fake-herdr-office.ts),
// one of them waiting on you. It photographs the HUD (floor label, dock, hint bar, the waiting banner), the
// menu, the floor menu, an employee's card, settings, help, the character picker, the emote wheel and a toast,
// and fails if any of them shows the 「·」 separator. Screenshots are named `<step>-<tag>.png`, so a run on the
// old build and one on the new give before and after pictures side by side.
//   node tests/browser/game-ui.mjs http://127.0.0.1:4731 <folder> <tag>
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';

const [base, out, tag = 'shot', only] = process.argv.slice(2);
if (!base || !out || !['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('Give a local fake herdr office and a folder');
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true, channel: 'chromium', args: ['--force-device-scale-factor=2', '--window-size=1440,987'] });
const dots = [];
try {
  const context = await browser.newContext({ locale: 'zh-CN', viewport: null });
  await context.addInitScript(() => {
    localStorage.setItem('agent-office.profile', JSON.stringify({ name: '验收', color: '#4f86f7', look: { skin: 2, hair: 1, style: 0 } }));
    localStorage.setItem('agent-office.settings', JSON.stringify({ muted: true, notify: false, view: 'third' }));
  });
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const shot = async (name) => {
    const text = await page.evaluate(() => document.body.innerText);
    if (text.includes('·')) dots.push({ name, lines: text.split('\n').filter((l) => l.includes('·')) });
    await page.screenshot({ path: `${out}/${name}-${tag}.png` });
  };
  const want = (name) => !only || only.split(',').includes(name);
  const toFloor = async () => {
    await page.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading') && window.__office.store.floors.some((f) => f.workers > 0));
    await page.evaluate(() => {
      const o = window.__office;
      const f = o.store.floors.find((x) => x.workers > 0);
      if (o.store.floor !== f.id) o.switchFloor(f.id);
    });
    await page.waitForFunction(() => window.__office.store.workers.size > 0 && window.__office.workerViews.size > 0);
  };
  await page.goto(`${base}/`);
  await toFloor();
  await page.locator('.elevator .close').click({ timeout: 3000 }).catch(() => {});
  await page.waitForTimeout(2500);
  // Stand at the long table so the hint bar has something to say.
  const toWorker = async (dy = 0.7) =>
    page.evaluate((dy) => {
      const o = window.__office, p = o.player;
      const v = [...o.workerViews.values()][0];
      const at = v.model.root.getWorldPosition(p.pos.clone());
      p.stand(); p.pos.set(at.x, 0, at.z + 3); p.camYaw = 0; p.camPitch = 0.25; p.camDist = 5; p.updateCamera(true);
      o.camera.updateMatrixWorld(); at.y += dy; at.project(o.camera);
      return { x: (at.x + 1) * innerWidth / 2, y: (1 - at.y) * innerHeight / 2 };
    }, dy);
  const point = await toWorker();
  await page.waitForTimeout(1500);
  if (want('hud')) await shot('01-画面');
  if (want('menu')) {
    await page.keyboard.press('Tab');
    await page.locator('.hud-menu').waitFor();
    await page.waitForTimeout(400);
    await shot('02-菜单');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
  }
  if (want('floors')) {
    await page.locator('#project').click();
    await page.locator('.floor-menu').waitFor();
    await page.waitForTimeout(400);
    await shot('03-楼层菜单');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
  }
  if (want('card')) {
    // Seen across the table, a worker's laptop covers the middle of them and a click there opens the laptop's
    // terminal instead (closed by its ✕: it keeps Esc for the pane), so the click goes to the body, then the head.
    for (const dy of [0.7, 1.3, 1.0, 1.6]) {
      const p2 = await toWorker(dy);
      await page.mouse.click(p2.x, p2.y);
      if (await page.locator('.staff-card').waitFor({ timeout: 2000 }).then(() => true, () => false)) break;
      await page.locator('.close:visible').first().click().catch(() => {});
    }
    await page.locator('.staff-card').waitFor();
    await page.waitForTimeout(1500);
    await shot('04-员工卡片');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
  }
  if (want('settings')) {
    await page.keyboard.press('Tab');
    await page.locator('.menu-item').filter({ hasText: /设置/ }).click();
    await page.locator('.settings-tab').first().waitFor();
    await page.waitForTimeout(400);
    await shot('05-设置');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
  }
  if (want('help')) {
    await page.keyboard.press('Tab');
    await page.locator('.menu-item').filter({ hasText: /操作说明/ }).click();
    await page.locator('.help').waitFor();
    await page.waitForTimeout(400);
    await shot('06-操作说明');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
  }
  if (want('elevator')) {
    await page.keyboard.press('Tab');
    await page.locator('.menu-item').filter({ hasText: /电梯/ }).first().click();
    await page.locator('.elevator').waitFor();
    await page.waitForTimeout(400);
    await shot('07-电梯');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
  }
  if (want('emotes')) {
    await page.mouse.click(720, 600);
    await page.keyboard.down('KeyT').catch(() => {});
    await page.evaluate(() => window.__office.emoteWheel?.open?.());
    await page.waitForTimeout(400);
    if (await page.locator('.emote-wheel:not(.hidden)').count()) await shot('08-表情轮盘');
    await page.keyboard.up('KeyT').catch(() => {});
    await page.keyboard.press('Escape');
  }
  if (want('hint')) {
    // Face a worker's desk from up close: the hint bar names it and shows the keys.
    await page.evaluate(() => {
      const o = window.__office, p = o.player;
      const v = [...o.workerViews.values()][1] ?? [...o.workerViews.values()][0];
      const at = v.model.root.getWorldPosition(p.pos.clone());
      p.setView?.('first');
      p.pos.set(at.x, 0, at.z + 1.6); p.camYaw = 0; p.lookPitch = -0.15;
    });
    await page.waitForFunction(() => (document.querySelector('#hint')?.textContent ?? '').trim().length > 0 && !document.querySelector('#hint')?.classList.contains('hidden'), null, { timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(600);
    await shot('10-提示栏');
  }
  if (want('panels')) {
    for (let i = 0; i < 3 && (await page.locator('.dock-panel[aria-pressed=false]').count()); i++) await page.locator('.dock-panel[aria-pressed=false]').first().click();
    if (!(await page.locator('.side section.panel:visible').count())) {
      await page.keyboard.press('Tab');
      await page.locator('.hud-menu').waitFor();
      for (const name of ['成员', '同事']) await page.locator('.hud-menu .ui-switch, .hud-menu [role=switch]').nth(name === '成员' ? 0 : 1).click().catch(() => {});
      await page.keyboard.press('Escape');
    }
    await page.waitForTimeout(600);
    await shot('11-成员面板');
  }
  if (want('character')) {
    await page.keyboard.press('Tab');
    await page.locator('.hud-menu').waitFor();
    await page.locator('.menu-item').filter({ hasText: /设置/ }).click();
    await page.locator('.settings-tab').first().waitFor();
    await page.getByRole('button', { name: /更改外观和名字/ }).click();
    await page.locator('.charsel').waitFor();
    await page.waitForTimeout(500);
    await shot('12-选择角色');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    await page.keyboard.press('Escape');
  }
  if (want('overview')) {
    await page.goto(`${base}/?overview`);
    await toFloor();
    await page.waitForTimeout(4000);
    await shot('09-俯视');
  }
  console.log(JSON.stringify({ errors: errors.slice(0, 5), dots }, null, 2));
  if (process.env.GAME_UI_STRICT) assert.deepEqual(dots, [], 'the 「·」 separator is on screen');
} finally {
  await browser.close();
}
