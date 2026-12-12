/** Disposable layout proof. No live office or pane is contacted; visitor employees are demo data.
 * node --import tsx tests/browser/meeting-loft.mts <evidence directory> before|after [all|shots|walks|visitor|failure]
 * Screenshots use Chromium's native 2x pixel ratio, never device emulation.
 */
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { chromium } from 'playwright-core';
import { loadConfig } from '../../src/server/config.js';
import { startServer } from '../../src/server/server.js';
import { startVisitorServer, VISITOR_DEFAULTS } from '../../src/server/visitor/server.js';
import { NO_FEATURES } from '../../src/shared/features.js';
import { ELEVATOR_DOOR } from '../../src/shared/flow.js';

const [out, phase, mode = 'all'] = process.argv.slice(2);
assert.ok(['all', 'shots', 'walks', 'visitor', 'failure'].includes(mode));
assert.ok(out && ['before', 'after'].includes(phase), 'Give an output directory and before|after');
await mkdir(out, { recursive: true });
const home = await mkdtemp(path.join(os.tmpdir(), 'meeting-loft-'));
const freePort = () => new Promise<number>(resolve => {
  const s = net.createServer();
  s.listen(0, '127.0.0.1', () => { const port = (s.address() as net.AddressInfo).port; s.close(() => resolve(port)); });
});
delete process.env.LINEAR_API_KEY;
process.env.AGENT_OFFICE_LINEAR_KEYCHAIN = 'meeting-loft-no-key';
delete process.env.AGENT_OFFICE_ROBOT_STATUS_URL;
delete process.env.AGENT_OFFICE_ROBOT_SEND_URL;
delete process.env.AGENT_OFFICE_ROBOT_SAY_URL;
const cfg = loadConfig(['--home', home, '--port', String(await freePort()), '--password', 'disposable-layout', '--no-open']);
cfg.source = 'herdr';
const publicDir = path.resolve('dist/public');
const office = await startServer(cfg, { publicDir, features: { ...NO_FEATURES, robot: true }, herdr: {
  pollMs: 100_000, projectsFile: path.join(home, 'none.toml'), eventsFile: path.join(home, 'none.jsonl'),
  details: { book: path.join(home, 'none.json'), roots: [], session: async () => undefined },
  run: async () => JSON.stringify({ result: { agents: [], workspaces: [] } }),
} });
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
let visitor: Awaited<ReturnType<typeof startVisitorServer>> | undefined;
const errors: string[] = [], checks: unknown[] = [];
try {
  browser = await chromium.launch({ headless: true, channel: 'chromium', args: [
    '--force-device-scale-factor=2', '--window-size=1440,987',
    ...(process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']),
  ] });
  const context = await browser.newContext({ viewport: null, locale: 'zh-CN' });
  await context.addInitScript(() => {
    localStorage.setItem('agent-office.language', 'zh-CN');
    localStorage.setItem('agent-office.profile', JSON.stringify({ name: '布局检查', color: '#4f86f7', look: { skin: 2, hair: 1, style: 0 } }));
    localStorage.setItem('agent-office.settings', JSON.stringify({ view: 'third', muted: true, notify: false }));
    localStorage.setItem('agent-office.floor', 'herdr-all');
    localStorage.setItem('agent-office.lite-declined', '1');
  });
  const page = await context.newPage();
  page.on('pageerror', e => errors.push(e.message));
  const ready = async () => {
    await page.waitForFunction(() => (window as any).__office?.net.up && !document.querySelector('#loading'), null, { timeout: 60000 });
    const close = page.locator('.elevator .close');
    if (await close.isVisible()) await close.click();
    await page.keyboard.press('Escape');
  };
  const shot = async (name: string, eye: number[], target: number[]) => {
    await page.evaluate(({ eye, target, name }) => {
      const o = (window as any).__office;
      o.player.clearKeys(); o.player.enabled = false;
      const render = o.renderer.__layoutRender ??= o.renderer.render.bind(o.renderer);
      o.renderer.render = (scene: any, camera: any) => {
        camera.position.set(...eye); camera.lookAt(...target);
        if (name === '会议室') { camera.fov = 65; camera.updateProjectionMatrix(); }
        camera.updateMatrixWorld();
        render(scene, camera);
      };
    }, { eye, target, name });
    await page.waitForTimeout(1000);
    await page.screenshot({ path: path.join(out, `${phase}-${name}.png`) });
    checks.push({ shot: `${phase}-${name}.png`, eye, target });
    console.log('截图完成', name);
  };
  /** Walk with the normal W control; only the initial spawn and heading are set by the harness. */
  const walk = async (name: string, from: number[], corners: number[][]) => {
    await page.evaluate(from => {
      const o = (window as any).__office, p = o.player;
      if (o.renderer.__layoutRender) o.renderer.render = o.renderer.__layoutRender;
      // Keep keyboard/collision updates responsive on software GPUs; restore native 2x for the proof.
      o.renderer.setPixelRatio(0.5);
      p.stand(); p.clearKeys(); p.enabled = true; p.setView('third');
      p.pos.set(from[0], 0, from[1]); p.vy = 0;
    }, from);
    for (const [i, [x, z]] of corners.entries()) {
      await page.keyboard.down('KeyW');
      try {
        const began = Date.now();
        for (;;) {
          const distance = await page.evaluate(({ x, z }) => {
            const p = (window as any).__office.player;
            p.camYaw = Math.atan2(-(x - p.pos.x), -(z - p.pos.z));
            p.camPitch = 0.45; p.camDist = 5;
            return Math.hypot(x - p.pos.x, z - p.pos.z);
          }, { x, z });
          if (distance < 0.3) break;
          if (Date.now() - began >= 60000) {
            const at = await page.evaluate(() => (window as any).__office.player.pos.toArray());
            assert.fail(`${name} is blocked at corner ${i + 1}: ${JSON.stringify(at)}`);
          }
          await page.waitForTimeout(75);
        }
      } finally { await page.keyboard.up('KeyW'); }
    }
    await page.evaluate(() => (window as any).__office.renderer.setPixelRatio(2));
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(out, `${phase}-行走-${name}.png`) });
    console.log('行走完成', name);
    checks.push({ route: name, from, corners, end: await page.evaluate(() => (window as any).__office.player.pos.toArray()) });
  };
  if (mode !== 'visitor') {
    await page.goto(`http://127.0.0.1:${cfg.port}/`);
    await ready();
    assert.equal(await page.evaluate(() => window.devicePixelRatio), 2);
    if (mode !== 'walks' && mode !== 'failure') {
      // Looking east/south from the lounge, like the supplied screenshot; matched before/after.
      await shot('老板角度', [6, 3.5, -6], [14.4, 3.5, 5.5]);
      await page.goto(`http://127.0.0.1:${cfg.port}/?overview`);
      await ready();
      await shot('俯视', [0, 55, 4], [0, 0, 0]);
      assert.equal(await page.evaluate(() => (window as any).__office.office.group.getObjectByName('boss-office-loft').visible), false);
      if (phase === 'after') {
        await page.goto(`http://127.0.0.1:${cfg.port}/`); await ready();
        await shot('会议室', [10.4, 2.1, 3], [16.3, 1.2, 8.2]);
        await shot('电视正面', [9.3, 2.25, -3], [17.9, 2.2, -3]);
        await shot('阁楼门牌', [13.5, 5.2, -4], [13.5, 5.75, 2]);
        const geometry = await page.evaluate(() => {
          const o = (window as any).__office, office = o.office;
          const second = office.group.getObjectByName('meeting-conclusion-board-2');
          const face = second.children.find((c: any) => c.material === office.meetingBoard.material);
          const sign = office.group.getObjectByName('boss-office-sign');
          const height = sign.geometry.parameters.height * sign.scale.y;
          return { chairs: [...office.desks.keys()].filter((id: string) => /^meeting-\d+$/.test(id)), liveBoard: !!face && !!face.material.map, signTop: sign.position.y + height / 2 };
        });
        assert.equal(geometry.chairs.length, 10);
        assert.equal(geometry.liveBoard, true);
        assert.ok(geometry.signTop < 6.6, 'the whole door sign is below the roof trim');
        checks.push({ geometry });
      }
    }
  }
  if (phase === 'after' && mode !== 'shots') {
    if (mode !== 'visitor') {
      if (mode !== 'failure') {
        await walk('电梯到长桌', ELEVATOR_DOOR, [[8.4, -9], [7.4, -4.5], [4.9, -3]]);
        await walk('电梯到新会议室', ELEVATOR_DOOR, [[8, -7], [8, 0.7], [10.7, 0.7], [10.7, 3.3], [16.3, 3.3], [16.52, 5.2]]);
        await walk('会议室到电视', [16.52, 5.2], [[16.3, 3.3], [10.7, 3.3], [10.7, -0.65], [15.9, -0.65], [15.9, -3]]);
        await walk('电梯到阁楼入口', ELEVATOR_DOOR, [[8, -7], [7.4, 10], [2.6, 10], [2.6, 12.1], [9.6, 12.1]]);
        assert.ok(await page.evaluate(() => (window as any).__office.player.pos.y > 2.9), 'the unchanged stairs reach the loft entrance');
      }
      // Failure path: the new west glass wall must stop walking through the meeting room.
      await page.evaluate(() => {
        const o = (window as any).__office, p = o.player;
        if (o.renderer.__layoutRender) o.renderer.render = o.renderer.__layoutRender;
        o.renderer.setPixelRatio(0.5);
        p.stand(); p.clearKeys(); p.enabled = true;
        p.pos.set(8.2, 0, 5.2); p.camYaw = -Math.PI / 2; p.vy = 0;
      });
      await page.keyboard.down('KeyW');
      try {
        await page.waitForFunction(() => (window as any).__office.player.pos.x > 8.5, null, { timeout: 10000 });
        await page.waitForTimeout(1400);
      } finally { await page.keyboard.up('KeyW'); }
      const blockedAt = await page.evaluate(() => (window as any).__office.player.pos.toArray());
      assert.ok(blockedAt[0] > 8.5 && blockedAt[0] < 9 && blockedAt[1] < 0.1, 'the walker advances, then the glass stops it');
      await page.evaluate(() => (window as any).__office.renderer.setPixelRatio(2));
      await page.waitForTimeout(500);
      await page.screenshot({ path: path.join(out, `${phase}-失败路径-玻璃阻挡.png`) });
      checks.push({ failurePath: 'walking east through the new glass is refused', blockedAt });
    }
    if (mode !== 'walks' && mode !== 'failure') {
      visitor = await startVisitorServer({ ...VISITOR_DEFAULTS, host: '127.0.0.1', port: await freePort(), publicDir, stateDir: path.join(home, 'visitor') });
      await page.goto(`http://127.0.0.1:${visitor.port}/`); await ready();
      const guideClose = page.locator('.visitor-guide .ui-close');
      if (await guideClose.isVisible()) await guideClose.click();
      await shot('访客大厅', [3, 7.5, -9], [13.1, 1.5, 3.5]);
      await walk('访客进会议室', ELEVATOR_DOOR, [[8, -7], [8, 0.7], [10.7, 0.7], [10.7, 3.3], [13.7, 3.3]]);
      await page.keyboard.press('KeyE');
      await page.waitForSelector('.room-window', { state: 'visible' });
      await page.waitForTimeout(800);
      assert.ok(await page.locator('.room-window').innerText());
      await page.screenshot({ path: path.join(out, `${phase}-访客审查窗口.png`) });
      await page.keyboard.press('Escape');
      await page.waitForSelector('.room-window', { state: 'detached' });
      checks.push({ visitor: 'E at the new table opens the shipped demo review; Esc returns to the hall' });
    }
  }
  assert.deepEqual(errors, []);
} finally {
  await writeFile(path.join(out, `${phase}-${mode}-browser.json`), JSON.stringify({ phase, mode, checks, errors, data: 'Isolated empty herdr snapshot; visitor server uses its shipped demo employees.', pixelRatio: 2 }, null, 2));
  await browser?.close(); visitor?.shutdown(); office.shutdown();
  await rm(home, { recursive: true, force: true });
}
