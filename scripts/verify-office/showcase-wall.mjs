// The lobby's showcase wall and the work boards on their own floors, in a throwaway office: the lobby's north wall
// from one fixed camera (before and after a change compare the same picture), then a walk round recorded as video:
// the showcase wall, each demo floor's boards, 其他's boards and the boss's 三件事 board up on the loft.
// Cameras and starting points are placed through the debug entry; floors are changed by riding the elevator.
// Usage: npm run verify -- showcase-wall --out <new folder> [--before]
import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { enter, openClient, runStep, watchErrors } from './drive.mjs';
import { doctorInstance, startInstance, stopInstance } from './instances.mjs';

/**
 * The verify office reads no Linear key, so the lobby's board (the boss's three things of the day) comes back as sample
 * cards, which never go up. This stands in for a real answer, made-up cards and all, for that one request.
 */
const TODAY = {
  kind: 'today', title: '今天', url: 'https://linear.app/example/view/today', readAt: Date.now(),
  columns: [
    { key: 'todo', label: '待办', total: 1, cards: [{ identifier: 'DEMO-3', title: '验证用：录一段骑行视频', url: 'https://linear.app/example/issue/DEMO-3' }] },
    { key: 'doing', label: '进行中', total: 1, cards: [{ identifier: 'DEMO-2', title: '验证用：试用新版大厅', url: 'https://linear.app/example/issue/DEMO-2' }] },
    { key: 'done', label: '完成', total: 1, cards: [{ identifier: 'DEMO-1', title: '验证用：选展示墙的截图', url: 'https://linear.app/example/issue/DEMO-1' }] },
  ],
};
const fakeToday = (page) => page.route(/\/linear\/board\?floor=herdr-all$/, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(TODAY) }));

/** The sky held still, so two runs light the wall the same. */
const pinSky = (page) => page.evaluate(() => window.__office.sky.show({ hour: 14, weather: 'clear', intensity: 0 }));

/** A fixed camera: from `eye`, looking at `at`, with `fov`. Undone by reloading. */
async function camera(page, eye, at, fov) {
  await page.evaluate(({ eye, at, fov }) => {
    const o = window.__office;
    o.hands.scene.visible = false;
    o.player.updateCamera = () => {
      o.camera.position.set(eye[0], eye[1], eye[2]);
      o.camera.fov = fov;
      o.camera.lookAt(at[0], at[1], at[2]);
      o.camera.updateProjectionMatrix();
    };
  }, { eye, at, fov });
  await page.waitForTimeout(800);
}

/** What each north-wall board and the loft board shows, and the cards the server gives this floor, read from the page. */
const boardsNow = (page) => page.evaluate(async () => {
  const o = window.__office;
  const titles = (cards) => cards.map((c) => c.title);
  const b = await (await fetch(`/workboards?floor=${encodeURIComponent(o.store.floor)}`, { cache: 'no-store' })).json();
  const shown = (obj) => { for (let x = obj; x; x = x.parent) if (!x.visible) return false; return true; };
  const w = o.world();
  return {
    floor: o.store.floors.find((f) => f.id === o.store.floor)?.name ?? o.store.floor,
    cards: { decisions: titles(b.decisions), doing: titles(b.doing), shipped: titles(b.shipped) },
    northBoards: Object.fromEntries(['issues', 'queue', 'pulls'].map((k) => [k, shown(w.boardMeshes[k])])),
    whiteboard: shown(o.office.whiteboard.group),
    showcase: o.office.showcase ? shown(o.office.showcase.group) : 'none',
    loftBoard: o.office.loftWhiteboard ? shown(o.office.loftWhiteboard.hanger) : 'none',
  };
});

export async function verifyShowcaseWall(args) {
  const before = args.includes('--before');
  const i = args.indexOf('--out');
  assert.ok(i >= 0 && args[i + 1], '--out 新目录 is required');
  const out = path.resolve(args[i + 1]);
  mkdirSync(path.dirname(out), { recursive: true });
  mkdirSync(out);
  const video = path.join(out, 'video');
  const report = { result: 'FAIL', before, startedAt: new Date().toISOString(), errors: [], shots: [], states: [], steps: [],
    boundary: '一次性 herdr 模拟实例，任务目录和部署记录是实例临时目录里编的；镜头和站位用调试入口，换楼层是真的坐电梯' };
  let entry, client, page;
  const shot = async (name) => {
    const file = path.join(out, `${name}.png`);
    await page.screenshot({ path: file, timeout: 15000 });
    report.shots.push(file);
    console.log(`截图 ${file}`);
  };
  const state = async (label) => {
    const s = { label, ...(await boardsNow(page)) };
    report.states.push(s);
    console.log(JSON.stringify(s));
    return s;
  };
  try {
    entry = await startInstance({ mode: 'herdr', workers: 6, projects: 2, features: { king: '国王', workBoards: true, bossOffice: true } });
    assert.ok((await doctorInstance(entry.port)).ok, '实例自检');
    client = await openClient({ client: 'chromium', base: entry.base, mode: entry.mode, size: [1440, 900], log: console.log, contextOptions: before ? {} : { recordVideo: { dir: video, size: { width: 1440, height: 900 } } } });
    page = client.page;
    if (!before) {
      await fakeToday(page);
      report.simulated = '阁楼白板的 Linear 回答（/linear/board?floor=herdr-all）是脚本编的，见 TODAY；其余都是实例的真实回答';
    }
    watchErrors(page, report.errors);
    await enter(page, entry.mode, console.log);
    await pinSky(page);
    // The lobby's north wall, straight on, from the same place every run.
    await camera(page, [-5, 2.7, 3], [-5, 2.5, -13], 62);
    await page.waitForTimeout(2500);
    await shot(before ? '01-大厅北墙-改前' : '01-大厅北墙-改后');
    await state('大厅');
    if (!before) {
      await page.reload();
      await enter(page, entry.mode, console.log);
      await pinSky(page);
      const walk = [
        { at: '-5,-5', face: '北', view: 'first', shot: '02-大厅展示墙走近' },
        { at: '-8,-9', face: '北', view: 'first', shot: '03-大厅展示墙-快递员' },
        { at: '-5,1', floor: 'demo-project', face: '北', view: 'first', shot: '04-demo-project-任务板' },
        { at: '-5,1', floor: 'demo-project-2', face: '北', view: 'first', shot: '05-demo-project-2-任务板' },
        { at: '-5,1', floor: '其他', face: '北', view: 'first', shot: '06-其他-任务板' },
        { at: '12,5,3', floor: 'lobby', face: '东', view: 'first', shot: '07-阁楼-三件事白板' },
      ];
      for (const [n, s] of walk.entries()) {
        report.steps.push(await runStep(page, { press: [], click: [], wait: 2.5, ...s }, out, n + 2, console.log));
        await pinSky(page);
        await state(s.shot);
      }
    }
    // A floor the office doesn't have gets no cards, rather than another floor's.
    report.unknownFloor = await page.evaluate(async () => (await fetch('/workboards?floor=herdr-project-0000000000000000', { cache: 'no-store' })).json());
    console.log(`没有的楼层 ${JSON.stringify(report.unknownFloor)}`);
    assert.deepEqual([report.unknownFloor.decisions.length, report.unknownFloor.doing.length, report.unknownFloor.shipped.length], [0, 0, 0]);
    report.result = 'PASS';
  } catch (e) {
    report.error = String(e?.stack ?? e);
    if (page) await page.screenshot({ path: path.join(out, '失败.png') }).catch(() => {});
    throw e;
  } finally {
    await client?.close().catch(() => {});
    try {
      for (const f of readdirSync(video)) renameSync(path.join(video, f), path.join(out, `走一圈录屏-${f}`));
      rmSync(video, { recursive: true });
    } catch { /* no video */ }
    if (entry) report.stopped = await stopInstance(entry.port);
    report.finishedAt = new Date().toISOString();
    writeFileSync(path.join(out, '清单.json'), JSON.stringify(report, null, 2));
    console.log(`证据目录 ${out}`);
  }
}
