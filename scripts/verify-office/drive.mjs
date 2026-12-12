// Driving a verify office's page the way a person does: keys, mouse clicks and the office's own windows.
// The one thing done through the page's debug handle (window.__office) is putting the king at a place
// and aiming the camera, and every time it is used it says so in the log (DEBUG_NOTE).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { chromium, _electron } from 'playwright-core';
import { faceOf, placeOf } from './places.ts';
import { ROOT } from './instances.mjs';
import { ROOF, ROOF_NAME } from '../../src/shared/rooftop.ts';
import { CASTLE_FLOOR, CASTLE_NAME } from '../../src/shared/castle.ts';

export const DEBUG_NOTE = '定位用了调试入口 window.__office.player（位置和镜头），不是真实走路';
const PROFILE = { name: '国王', color: '#4f86f7', look: { skin: 2, hair: 1, style: 0 } };
/** Reliable headless defaults: Metal on a Mac, SwiftShader on Linux; verify the actual renderer in the manifest. */
const GPU = process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

/**
 * On Linux without sudo (the Windows machine's WSL), the libraries Chromium needs and the system lacks
 * can be unpacked from their .deb files into LIBS; docs/verify-office.md has the commands.
 */
const LIBS = path.join(os.homedir(), '.local/share/verify-office-libs/root/usr/lib/x86_64-linux-gnu');
const chromiumEnv = () => (process.platform === 'linux' && existsSync(LIBS) ? { ...process.env, LD_LIBRARY_PATH: [LIBS, process.env.LD_LIBRARY_PATH].filter(Boolean).join(':') } : undefined);

/** Seconds since the last key press or mouse move on this Mac (ioreg), or undefined elsewhere. */
function idleSeconds() {
  try {
    const out = execFileSync('ioreg', ['-c', 'IOHIDSystem'], { encoding: 'utf8' });
    return Math.floor(Number(/"HIDIdleTime" = (\d+)/.exec(out)[1]) / 1e9);
  } catch { return undefined; }
}

/** Throws unless the desktop client may open now: on a Mac, nobody at the keyboard for a minute (or `anyway`). */
export function desktopAllowed(anyway) {
  if (process.platform !== 'darwin') throw new Error('桌面客户端只在 macOS 上跑；WSL 里用 --client chromium');
  const idle = idleSeconds();
  if (!anyway && (idle ?? 0) < 60) throw new Error(`桌面客户端会在屏幕上弹出窗口，有人正在用这台电脑（${idle} 秒前有输入）。空闲一分钟后再跑，或加 --desktop-anyway`);
}

/**
 * Opens the office at `base` (with `query` after it, Chromium only): headless Chromium at 2x pixels, or the desktop client's dev build
 * (desktop/) with a data folder of its own, pointed at `base`'s port. The desktop window shows on the
 * screen, so it waits for a minute without anyone at the keyboard unless `anyway`.
 */
export async function openClient({ client, base, query = '', language = 'zh-CN', mode, size, anyway, log, contextOptions = {} }) {
  const [width, height] = size;
  if (client === 'desktop') {
    desktopAllowed(anyway);
    const userData = mkdtempSync(path.join(os.tmpdir(), 'verify-office-desktop-'));
    const electron = createRequire(path.join(ROOT, 'desktop/package.json'))('electron');
    const port = new URL(base).port;
    const app = await _electron.launch({
      executablePath: electron,
      args: [`--user-data-dir=${userData}`, '--force-device-scale-factor=2', path.join(ROOT, 'desktop')],
      cwd: path.join(ROOT, 'desktop'),
      env: { PATH: process.env.PATH, HOME: process.env.HOME, AGENT_OFFICE_DESKTOP_PORT: port, AGENT_OFFICE_DESKTOP_CONFIG: path.join(userData, 'none.json') },
    });
    const page = await app.firstWindow();
    await page.waitForURL((u) => u.href.startsWith(base), { timeout: 60_000 });
    log(`桌面客户端开发版，数据目录 ${userData}，连 ${base}`);
    if (mode === 'herdr') {
      await page.evaluate((p) => localStorage.setItem('agent-office.profile', JSON.stringify(p)), PROFILE);
      await page.reload();
    }
    return { page, close: async () => { await app.close().catch(() => {}); rmSync(userData, { recursive: true, force: true }); } };
  }
  // On a Mac, Playwright's headless shell: a browser with no app or window at all, because the full Chromium's headless mode
  // has pulled the pointer onto another screen there while someone was using it. VERIFY_OFFICE_HEADLESS_SHELL=0 or 1 overrides.
  const shellEnv = process.env.VERIFY_OFFICE_HEADLESS_SHELL;
  const shell = shellEnv ? shellEnv === '1' : process.platform === 'darwin';
  const browser = await chromium.launch({ headless: true, ...(shell ? {} : { channel: 'chromium' }), env: chromiumEnv(), args: [...GPU, '--force-device-scale-factor=2', `--window-size=${width},${height}`] });
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, locale: language, ...contextOptions });
  if (mode === 'herdr') await context.addInitScript((p) => { if (!localStorage.getItem('agent-office.profile')) localStorage.setItem('agent-office.profile', JSON.stringify(p)); }, PROFILE);
  const page = await context.newPage();
  await page.goto(query ? `${base}/?${query}` : base);
  return { page, close: () => browser.close() };
}

/** Page errors and console errors from now on, into `errors`. */
export function watchErrors(page, errors) {
  page.on('pageerror', (e) => errors.push(`页面报错：${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`控制台错误：${m.text()}`); });
}

const frames = async (page, n = 8) => {
  const f = await page.evaluate(() => window.__office.renderer.info.render.frame);
  await page.waitForFunction(({ f, n }) => window.__office.renderer.info.render.frame > f + n, { f, n });
};
const hint = (page) => page.evaluate(() => { const h = document.querySelector('#hint'); return !h || h.classList.contains('hidden') ? '' : h.innerText.replace(/\s*\n\s*/g, ' '); });

/**
 * Into the office from its front page: a visitor types a name and walks in, the herdr office's king
 * already has his profile. Then out of the elevator he arrives in: W held for 2.6 s, as a person does.
 */
export async function enter(page, mode, log) {
  if (mode === 'visitor') {
    await page.locator('.charsel input[type=text]').fill('验证');
    await page.locator('.charsel button', { hasText: /进入办公室|Enter the office/ }).click();
  }
  await page.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'), null, { timeout: 90_000 });
  await page.waitForTimeout(1500);
  if (await page.locator('.visitor-guide button').first().isVisible().catch(() => false)) await page.locator('.visitor-guide button').first().click();
  if (await page.locator('.elevator .close').isVisible().catch(() => false)) await page.locator('.elevator .close').click();
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__office.player.enabled);
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(2600);
  await page.keyboard.up('KeyW');
  await page.waitForTimeout(800);
  log('进门：按住 W 走出电梯（真实键盘）');
}

/** Waits (up to 4 s) for windows and menus to finish their open animations: a slow machine is still fading one in. */
const settle = (page) => page.waitForFunction(() => document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity && a.effect?.target?.closest?.('.backdrop, .modal, .staff-card, [role=dialog], [role=menu]')).every((a) => a.playState !== 'running'), null, { timeout: 4000 }).catch(() => {});

/** Closes whatever window is open with Esc, as a person would, until none is. */
async function closeWindows(page) {
  for (let i = 0; i < 3 && (await page.locator('.modal, .staff-card, [role=dialog], [role=menu]').count()); i++) {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
  }
}

const floorNow = (page) => page.evaluate(({ roof, castle }) => {
  const o = window.__office.store;
  const floors = o.floors.map((f) => ({ id: f.id, name: f.name, workers: f.workers }));
  return { id: o.floor, name: o.floor === roof ? (navigator.language.startsWith('zh') ? '天台酒吧' : 'Rooftop bar') : o.floor === castle ? '地下 城堡' : floors.find((f) => f.id === o.floor)?.name, floors };
}, { roof: ROOF, castle: CASTLE_FLOOR });

/** Which floor `want` means: a floor's name or id, its number (1 is the lowest), 'lobby' or 'busiest'. */
function pickFloor(floors, want) {
  if ([ROOF, ROOF_NAME, '天台', '天台酒吧'].includes(want)) return { id: ROOF, name: /[\u3400-\u9fff]/.test(want) ? '天台酒吧' : ROOF_NAME };
  if ([CASTLE_FLOOR, CASTLE_NAME, '地下城堡'].includes(want)) return { id: CASTLE_FLOOR, name: CASTLE_NAME };
  if (want === 'lobby') return floors[0];
  if (want === 'busiest') return [...floors].sort((a, b) => b.workers - a.workers)[0];
  const n = Number(want);
  return floors.find((f) => f.name === want || f.id === want) ?? (Number.isInteger(n) ? floors[n - 1] : undefined);
}

/** Puts the king somewhere on this floor and aims the camera (the debug handle; see DEBUG_NOTE). */
async function place(page, spec) {
  return page.evaluate((s) => {
    const o = window.__office, p = o.player;
    let at = s.stand, look = s.look;
    if (at === 'table') {
      const chairs = [...o.world().desks.values()].filter((d) => d.def.table && d.group.visible).map((d) => d.def);
      if (!chairs.length) return { error: '这一层没有长桌（没人的楼层不摆桌子）' };
      const xs = chairs.map((d) => d.x), zs = chairs.map((d) => d.z);
      const mid = { x: (Math.min(...xs) + Math.max(...xs)) / 2, z: (Math.min(...zs) + Math.max(...zs)) / 2 };
      at = { x: Math.max(...xs) + 3.5, y: 0, z: mid.z };
      look = look ?? mid;
    } else if (at.kind) {
      const it = o.office.interactables.find((i) => i.kind === at.kind && !i.off);
      if (!it) return { error: `这一层没有 ${at.kind}（功能没开，或不在这层）` };
      const toward = look ?? { x: it.x, z: it.z };
      const dx = it.x - toward.x, dz = it.z - toward.z, len = Math.hypot(dx, dz) || 1;
      at = { x: it.x - (dx / len) * at.back, y: it.y ?? 0, z: it.z - (dz / len) * at.back };
      look = { x: it.x, z: it.z };
    }
    if (p.seat) p.stand();
    p.clearKeys();
    p.pos.set(at.x, at.y, at.z);
    p.vy = 0;
    const yaw = look ? Math.atan2(look.x - at.x, look.z - at.z) : p.facing;
    p.facing = yaw;
    p.camYaw = yaw - Math.PI;
    if (p.view === 'third') {
      if (s.camDist) p.camDist = s.camDist;
      if (s.camPitch != null) p.camPitch = s.camPitch;
    } else p.lookPitch = s.lookPitch ?? -0.1;
    p.updateCamera(true);
    return { at: { x: +at.x.toFixed(2), y: at.y, z: +at.z.toFixed(2) }, facing: +yaw.toFixed(2) };
  }, spec);
}

/** First or third person through 设置 → 镜头 (Settings in English), from the menu (Tab), as a person switches it. */
async function setView(page, view) {
  if ((await page.evaluate(() => window.__office.player.view)) === view) return;
  await page.keyboard.press('Tab');
  await page.getByRole('menuitem', { name: /设置|Settings/ }).press('Enter');
  await page.getByRole('radio', { name: view === 'first' ? /第一人称|First person/ : /第三人称|Third person/ }).press('Enter');
  await page.locator('.settings .close').press('Enter');
  await page.waitForFunction((v) => window.__office.player.view === v, view);
  await page.waitForTimeout(300);
}

/** Rides the elevator to `floor`: stands at its door (debug handle), E, then the floor's button (real keys and a click). */
async function ride(page, floor, log) {
  const from = await floorNow(page);
  if (from.id === CASTLE_FLOOR && floor.id === ROOF) {
    // A map of its own cannot ride directly to the office roof; go through the lobby.
    await ride(page, from.floors[0], log);
    return ride(page, floor, log);
  }
  if (from.id === CASTLE_FLOOR) {
    // The castle is its own map, with no physical elevator at the office's coordinates.
    await page.locator('#project').click();
    await page.locator('.floor-menu .floor-item.add').click();
  } else {
    // A step in front of its door, facing it: E picks what you face in first person.
    const at = await place(page, { stand: { kind: 'elevator', back: 1.2 }, look: { x: 8, z: 0 }, camDist: 4, camPitch: 0.35 });
    if (at.error) throw new Error(at.error);
    await frames(page);
    await page.keyboard.press('KeyE');
  }
  const panel = page.locator('.elevator');
  await panel.waitFor({ timeout: 10_000 });
  // Project names can be prefixes of one another (demo-project and demo-project-2).
  const name = floor.id === ROOF ? /^(天台酒吧|Rooftop bar)$/
    : floor.id === 'herdr-all' || floor.name === '大厅' ? /^(大厅|Lobby)$/
    : floor.id === 'herdr-other' ? /^(其他|Other)$/
    : floor.id === CASTLE_FLOOR ? /^(地下\s*城堡|Underground castle)$/ : floor.name;
  await panel.locator('.floor-btn').filter({ has: page.getByText(name, { exact: true }) }).first().click();
  await page.waitForFunction((id) => window.__office.store.floor === id, floor.id, { timeout: 30_000 });
  await page.waitForFunction(() => window.__office.player.enabled && !document.querySelector('.elevator'), null, { timeout: 30_000 });
  await page.waitForTimeout(2500);
  log(from.id === CASTLE_FLOOR ? `离开地下城堡：点楼层牌 → 电梯 →「${floor.name}」（真实点击；城堡没有办公室的电梯坐标）` : `坐电梯到「${floor.name}」：电梯口按 E，点楼层按钮（真实输入；站到电梯口用了调试入口）`);
}

/** Stands behind `name`'s chair looking at them, then clicks them: their staff card opens. */
async function openCard(page, name, log) {
  const spot = await page.evaluate((name) => {
    const o = window.__office, p = o.player;
    const w = [...o.store.workers.values()].find((w) => w.name === name);
    if (!w) return { error: `这一层没有叫 ${name} 的员工；在的有：${[...o.store.workers.values()].map((w) => w.name).join('、')}` };
    const d = o.plan().byId.get(w.deskId);
    if (p.seat) p.stand();
    p.clearKeys();
    p.pos.set(d.x + Math.sin(d.rotY) * 2.4, 0, d.z + Math.cos(d.rotY) * 2.4);
    p.facing = d.rotY + Math.PI;
    p.camYaw = d.rotY;
    p.lookPitch = -0.2;
    p.camDist = 4;
    p.camPitch = 0.35;
    p.updateCamera(true);
    return { id: w.id, seat: w.deskId };
  }, name);
  if (spot.error) throw new Error(spot.error);
  await frames(page, 12);
  const xy = await page.evaluate((id) => {
    const o = window.__office, v = o.workerViews.get(id);
    o.camera.updateMatrixWorld();
    o.scene.updateMatrixWorld(true);
    const p = v.model.root.getWorldPosition(v.model.root.position.clone());
    p.y += 0.5;
    p.project(o.camera);
    return { x: ((p.x + 1) * innerWidth) / 2, y: ((1 - p.y) * innerHeight) / 2 };
  }, spot.id);
  await page.mouse.click(xy.x, xy.y);
  await page.locator('.staff-card').waitFor({ timeout: 10_000 });
  await page.waitForTimeout(1200);
  log(`打开 ${name} 的员工卡片：站到 ${spot.seat} 背后（调试入口），鼠标点他（真实点击 ${Math.round(xy.x)},${Math.round(xy.y)}）`);
}

/**
 * One step: to its floor, to its place, the view, then what it does (a card, the menu, keys, a click),
 * then its pictures: one, or one every `every` seconds for `for` seconds. Returns what it did and saw.
 */
export async function runStep(page, step, out, index, log) {
  const started = performance.now();
  const done = { step: index, at: step.at ?? null, did: [], shots: [], captureSeconds: [] };
  const say = (line) => { done.did.push(line); log(line); };
  await closeWindows(page);
  const spec = step.at ? placeOf(step.at) : undefined;
  const wantFloor = step.floor ?? spec?.floor;
  if (wantFloor) {
    const now = await floorNow(page);
    const floor = pickFloor(now.floors, wantFloor);
    if (!floor) throw new Error(`没有楼层「${wantFloor}」；有：${now.floors.map((f) => f.name).join('、')}`);
    if (floor.id !== now.id) await ride(page, floor, say);
  }
  const view = step.view ?? spec?.view;
  if (view) await setView(page, view);
  if (spec) {
    const look = step.face ? faceOf(step.face, typeof spec.stand === 'object' && 'x' in spec.stand ? spec.stand : { x: 0, z: 0 }) : spec.look;
    const pitch = step.pitch == null ? {} : { lookPitch: step.pitch, camPitch: step.pitch };
    const at = await place(page, { ...spec, ...pitch, look });
    if (at.error) throw new Error(at.error);
    say(`走到「${step.at}」${JSON.stringify(at)}（${DEBUG_NOTE}）`);
    await frames(page, 12);
  }
  if (step.card) await openCard(page, step.card, say);
  if (step.menu) {
    await page.keyboard.press('Tab');
    await page.getByRole('menuitem').first().waitFor({ timeout: 5000 });
    say('按 Tab 打开菜单（真实键盘）');
  }
  for (const key of step.press) {
    await page.keyboard.press(key);
    await page.waitForTimeout(500);
    say(`按 ${key}（真实键盘）`);
  }
  for (const c of step.click) {
    await page.mouse.click(c[0], c[1]);
    await page.waitForTimeout(500);
    say(`点击 ${c[0]},${c[1]}（真实鼠标）`);
  }
  await page.waitForTimeout(step.wait * 1000);
  await settle(page);
  const floor = await floorNow(page);
  done.floor = floor.name;
  done.hint = await hint(page);
  // The projector's film when it's on (--briefings): which one, and whether it's playing.
  const projector = await page.evaluate(() => window.__projector?.state?.());
  if (projector) done.projector = projector;
  const name = step.shot ?? `${String(index).padStart(2, '0')}-${step.at ?? floor.name}${step.card ? `-${step.card}卡片` : ''}${step.menu ? '-菜单' : ''}`;
  if (step.every) {
    const start = Date.now();
    while (Date.now() - start < step.for * 1000) {
      const t = Date.now() - start;
      const file = path.join(out, `${name}-${String(t).padStart(5, '0')}ms.png`);
      const captureStarted = performance.now();
      await page.screenshot({ path: file });
      done.captureSeconds.push((performance.now() - captureStarted) / 1000);
      done.shots.push(file);
      const next = start + (done.shots.length * step.every * 1000);
      if (next > Date.now()) await page.waitForTimeout(next - Date.now());
    }
    say(`连续截图 ${done.shots.length} 张（每 ${step.every} 秒一张，共 ${step.for} 秒，文件名是实际毫秒）`);
  } else {
    const file = path.join(out, `${name}.png`);
    const captureStarted = performance.now();
    await page.screenshot({ path: file });
    done.captureSeconds.push((performance.now() - captureStarted) / 1000);
    done.shots.push(file);
    say(`截图 ${file}`);
  }
  done.elapsedSeconds = (performance.now() - started) / 1000;
  return done;
}
