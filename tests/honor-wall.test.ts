// The lobby's honor wall (shared/honor-wall.ts, server/herdr/honor-wall.ts). Merged pull requests from a gh that
// answers as GitHub does, in different weeks and on different branches, come out as each week's top employee under
// the task name over their head and as the building's milestones; the week turns at Monday midnight by the office's
// clock; whose each merge was survives a restart, and a broken or tampered file is cleaned on the way back in; and
// what a guest at the LAN door gets is task names, counts and dates, never a repository, a link or a branch.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import { HONOR_FLOOR, HONOR_STAND, HONOR_WALL, honorWallHangs, type HonorWall } from '../src/shared/honor-wall.js';
import { statusBoardsOn } from '../src/shared/lobby-boards.js';
import { AISLES, FREESTANDING, STOPS } from '../src/shared/flow.js';
import { BOARDS, FLOOR } from '../src/shared/layout.js';
import { THANKS_WALL } from '../src/shared/thanks.js';
import { lanAsset } from '../src/server/lan-visitor/http.js';
import type { ServerMsg } from '../src/shared/protocol.js';
import { startHonorWall, wallOf, type HonorWallOptions } from '../src/server/herdr/honor-wall.js';
import { lanOutput } from '../src/server/lan-visitor/output.js';
import type { Ctx } from '../src/server/office/context.js';
import type { Client } from '../src/server/office/client.js';

/** A moment by the office's clock: year, month (1 to 12), day, and the time of day. */
const at = (y: number, mo: number, d: number, h = 12, mi = 0, s = 0) => new Date(y, mo - 1, d, h, mi, s).getTime();
/** A Tuesday morning. Its week began on Monday 2026-10-05. */
const NOW = at(2026, 10, 6, 9);

/** Three employees in the office now: their ids, herdr names and folders, as the ceremony matches branches to them. */
const WORKERS = [
  { id: 'h-lobby-honor', name: 'lobby-honor', cwd: '/w/agent-office-worktrees/大厅荣誉墙' },
  { id: 'h-fix-1257-dev', name: 'fix-1257-dev', cwd: '/w/openmy-dev' },
  { id: 'h-shop-favorites', name: 'shop-favorites', cwd: '/w/shop' },
];
/** The task name over each one's head: the dispatcher's label, or the topic the office made up. */
const INFO: Record<string, { name: string; topic?: string; headLabel?: { name: string; task: string } }> = {
  'h-lobby-honor': { name: 'lobby-honor', headLabel: { name: '大厅荣誉墙', task: '' } },
  'h-fix-1257-dev': { name: 'fix-1257-dev', topic: '修测试隔离' },
  'h-shop-favorites': { name: 'shop-favorites', headLabel: { name: '商品收藏', task: '' } },
};
/** Branches that fit one employee each, and one that fits nobody. */
const BRANCH = { honor: 'feat/lobby-honor-wall', fix: 'fix/1257-tests-isolate', shop: 'feat/shop-favorites-list', nobody: 'chore/deps-audit' };

type Pr = { number: number; title: string; headRefName: string; mergedAt: string; url: string };
/** A gh that answers `pr list --state merged` for each repository from `lists`, and nothing else. */
function fakeGh(lists: Record<string, Pr[]>, asked: string[][] = []) {
  return async (args: string[]) => {
    asked.push(args);
    const repo = args[args.indexOf('-R') + 1];
    return args[0] === 'pr' && args[1] === 'list' && args.includes('merged') ? JSON.stringify(lists[repo] ?? []) : '';
  };
}

/** Merged pull requests in `repo`, numbered from `from`: one on `branch` at each of `times`. */
function prs(repo: string, from: number, branch: string, times: number[]): Pr[] {
  return times.map((t, i) => ({ number: from + i, title: `新增：第 ${from + i} 个`, headRefName: branch, mergedAt: new Date(t).toISOString(), url: `https://github.com/${repo}/pull/${from + i}` }));
}

/** An office just big enough for the wall: its data folder, and a lobby that keeps what it's sent. */
function office(t: test.TestContext, dir = mkdtempSync(path.join(os.tmpdir(), 'office-honor-'))) {
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const sent: ServerMsg[] = [];
  const lobby = { id: HONOR_FLOOR };
  const ctx = { cfg: { dataDir: dir }, floors: new Map([[HONOR_FLOOR, lobby]]), toFloor: (floor: object, msg: ServerMsg) => floor === lobby && sent.push(msg) } as unknown as Ctx;
  const start = (over: Partial<HonorWallOptions> = {}) => {
    const wall = startHonorWall(ctx, { workers: () => WORKERS, worker: (id) => INFO[id], now: () => NOW, repos: [], gh: async () => '', ...over });
    t.after(() => wall.stop());
    return wall;
  };
  return { dir, sent, start, walls: () => sent.flatMap((m) => (m.t === 'honor.wall' ? [m.wall] : [])) };
}

/** Five weeks of merges in two repositories, oldest first. */
function history() {
  const A = 'acme/agent-office', S = 'acme/shop';
  return {
    [A]: [
      // In August, before the wall's four weeks: seventy nobody's, which count only for the building.
      ...prs(A, 1, BRANCH.nobody, Array.from({ length: 70 }, (_, i) => at(2026, 8, 1 + Math.floor(i / 3), 9 + (i % 3)))),
      // Three weeks ago (09-14): three nobody's. No trophy.
      ...prs(A, 71, BRANCH.nobody, [at(2026, 9, 14, 9), at(2026, 9, 16, 9), at(2026, 9, 20, 23, 59)]),
      // Two weeks ago (09-21): four each, and lobby-honor got to four first.
      ...prs(A, 74, BRANCH.honor, [at(2026, 9, 21, 9), at(2026, 9, 22, 9), at(2026, 9, 23, 9), at(2026, 9, 24, 9)]),
      ...prs(A, 78, BRANCH.fix, [at(2026, 9, 21, 10), at(2026, 9, 22, 10), at(2026, 9, 23, 10), at(2026, 9, 25, 10)]),
      // Last week (09-28): five fixes and two nobody's here, seven in the shop.
      ...prs(A, 82, BRANCH.fix, [at(2026, 9, 28, 9), at(2026, 9, 29, 9), at(2026, 9, 30, 9), at(2026, 10, 1, 9), at(2026, 10, 2, 9)]),
      ...prs(A, 87, BRANCH.nobody, [at(2026, 9, 29, 15), at(2026, 10, 3, 15)]),
      // This week: lobby-honor three times, the first on the stroke of Monday midnight; one nobody's.
      ...prs(A, 89, BRANCH.honor, [at(2026, 10, 5, 0, 0, 0), at(2026, 10, 5, 10), at(2026, 10, 6, 8)]),
      ...prs(A, 92, BRANCH.nobody, [at(2026, 10, 5, 11)]),
    ],
    // The shop's last of its seven last week is a second before Monday: it is last week's, not this week's.
    [S]: [
      ...prs(S, 1, BRANCH.shop, [at(2026, 9, 28, 11), at(2026, 9, 29, 11), at(2026, 9, 30, 11), at(2026, 10, 1, 11), at(2026, 10, 2, 11), at(2026, 10, 3, 11), at(2026, 10, 4, 23, 59, 59)]),
      ...prs(S, 8, BRANCH.shop, [at(2026, 10, 5, 9), at(2026, 10, 6, 7)]),
    ],
  };
}

test('each week the employee with the most merges gets the trophy under their task name, and the building lights its milestones', async (t) => {
  const o = office(t);
  const lists = history();
  const asked: string[][] = [];
  const wall = o.start({ repos: Object.keys(lists), gh: fakeGh(lists, asked) });
  await wall.read();
  const v = wall.view();
  assert.equal(v.total, 101, 'every merge counts for the building, nobody\'s too');
  assert.deepEqual(v.weeks, [
    { week: '2026-10-05', merged: 6, top: { name: '大厅荣誉墙', count: 3 } },
    { week: '2026-09-28', merged: 14, top: { name: '商品收藏', count: 7 } },
    { week: '2026-09-21', merged: 8, top: { name: '大厅荣誉墙', count: 4 } },
    { week: '2026-09-14', merged: 3 },
  ]);
  assert.deepEqual(v.ranking, [{ name: '大厅荣誉墙', count: 3 }, { name: '商品收藏', count: 2 }], "this week's ranking: nobody's merges aren't in it");
  // The 100th merge by time is the shop's second of this week (10-06 07:00); lobby-honor's at 08:00 is the 101st.
  assert.deepEqual(v.milestones, [{ goal: 100, reached: '2026-10-06' }, { goal: 200 }, { goal: 500 }]);
  assert.deepEqual(o.walls().at(-1), v, 'the lobby is told what the wall shows');
  // gh was asked for the whole list of each repository, read only.
  for (const args of asked) assert.deepEqual(args.slice(0, 5), ['pr', 'list', '-R', args[3], '--state']);
  assert.ok(asked.every((a) => a.includes('--limit') && Number(a[a.indexOf('--limit') + 1]) >= 1000), 'the whole list, not the last ten');
});

test('the week turns at Monday midnight by the office\'s clock, wherever the office is', () => {
  const was = process.env.TZ;
  try {
    for (const tz of ['Asia/Shanghai', 'America/Los_Angeles', 'Europe/London']) {
      process.env.TZ = tz;
      const by = { id: 'h-a', name: '甲' };
      const sunday = at(2026, 10, 4, 23, 59, 59), monday = at(2026, 10, 5, 0, 0, 0);
      const v = wallOf([{ key: 'o/r#1', at: sunday, by }, { key: 'o/r#2', at: monday, by }, { key: 'o/r#3', at: monday + 1000, by }], at(2026, 10, 11, 23, 59, 59));
      assert.deepEqual(v.weeks.slice(0, 2), [
        { week: '2026-10-05', merged: 2, top: { name: '甲', count: 2 } },
        { week: '2026-09-28', merged: 1, top: { name: '甲', count: 1 } },
      ], tz);
      // A Sunday night is still this week; the Monday after, it is last week.
      assert.equal(wallOf([], at(2026, 10, 11, 23, 59, 59)).weeks[0].week, '2026-10-05', tz);
      assert.equal(wallOf([], at(2026, 10, 12, 0, 0, 0)).weeks[0].week, '2026-10-12', tz);
    }
  } finally {
    if (was === undefined) delete process.env.TZ;
    else process.env.TZ = was;
  }
});

test('a merge the ceremony announces is the employee it names, under the name over their head; one it names nobody for only counts', async (t) => {
  const o = office(t);
  const wall = o.start();
  const merge = (number: number, workerId?: string) => ({ t: 'merge.celebrate' as const, repo: 'acme/agent-office', number, title: '标题', branch: 'feat/x', url: 'https://github.com/acme/agent-office/pull/1', workerId, mergedAt: NOW - 60_000 });
  wall.heard(merge(101, 'h-shop-favorites'));
  wall.heard(merge(102));
  // Gone by the time the merge is heard: counted, nobody's.
  wall.heard(merge(103, 'h-closed-pane'));
  // The same pull request twice is one merge.
  wall.heard(merge(101, 'h-shop-favorites'));
  wall.heard({ t: 'tests.state', workerId: 'h-shop-favorites', state: 'passed', summary: '' });
  const v = wall.view();
  assert.equal(v.total, 3);
  assert.deepEqual(v.ranking, [{ name: '商品收藏', count: 1 }]);
  assert.deepEqual(v.weeks[0], { week: '2026-10-05', merged: 3, top: { name: '商品收藏', count: 1 } });
  assert.equal(o.walls().length, 3, 'the lobby hears of each new merge, and not of one it already had');
});

test('whose each merge was survives a restart; a broken file is an empty wall, and what is read back is cleaned', async (t) => {
  const o = office(t);
  const lists = history();
  const first = o.start({ repos: Object.keys(lists), gh: fakeGh(lists) });
  await first.read();
  const before = first.view();
  first.stop();
  // gh is down after the restart: the wall still shows what it had.
  const again = o.start({ repos: Object.keys(lists), gh: async () => '' });
  await again.read();
  assert.deepEqual(again.view(), before);
  again.stop();

  const file = path.join(o.dir, 'honor-wall.json');
  writeFileSync(file, '{ not json');
  assert.deepEqual(o.start().view().weeks[0], { week: '2026-10-05', merged: 0 }, 'a broken file is an empty wall');
  assert.equal(o.start().view().total, 0);

  writeFileSync(file, JSON.stringify({ merges: [
    { key: 'acme/app#1', at: at(2026, 10, 5, 9), by: { id: 'h-a', name: '\u202e甲\u200b<script>' + '长'.repeat(40) } },
    { key: 'acme/app#1', at: at(2026, 10, 5, 10), by: { id: 'h-b', name: '乙' } },
    { key: '../../etc/passwd#2', at: at(2026, 10, 5, 9) },
    { key: 'acme/app#x', at: at(2026, 10, 5, 9) },
    { key: 'acme/app#3', at: '2026-10-05' },
    { key: 'acme/app#4', at: at(2027, 1, 1) },
    { key: 'acme/app#5', at: at(2026, 10, 5, 9), by: { id: 'h-c c', name: '丙' } },
    { key: 'acme/app#6', at: at(2026, 10, 5, 9), by: { id: 'h-d', name: '\u0000\u200d ' } },
    null, 'acme/app#7', 42,
  ] }));
  const cleaned = o.start().view();
  assert.equal(cleaned.total, 3, 'one of each pull request; no made-up keys, dates that aren\'t, or merges a year from now');
  assert.equal(cleaned.ranking.length, 1, 'an id that isn\'t one and a name with nothing in it are nobody');
  const name = cleaned.ranking[0].name;
  assert.ok(name.startsWith('甲'), name);
  assert.ok([...name].length <= 24, 'a name is cut to the wall\'s length');
  assert.doesNotMatch(name, /[<>\u0000-\u001f\u200b-\u200f\u202a-\u202e]/, 'no hidden characters or markup');
});

test('the lobby hangs the honor wall where the services board was, and no other floor does', () => {
  assert.equal(honorWallHangs(HONOR_FLOOR), true);
  assert.equal(statusBoardsOn(HONOR_FLOOR), false, 'the services board stays off the lobby while the honor wall hangs there');
  assert.equal(honorWallHangs('herdr-project-0d244fe929fb1e2b'), false);
  assert.equal(honorWallHangs(null), false);
  // On the east wall, within the services board's stretch of it, and clear of the thanks wall south of it.
  const board = BOARDS.services;
  assert.equal(HONOR_WALL.x, board.x);
  assert.ok(HONOR_WALL.z - HONOR_WALL.width / 2 >= board.z - board.width / 2 - 0.15 && HONOR_WALL.z + HONOR_WALL.width / 2 <= board.z + board.width / 2 + 0.15, 'within the services board\'s place');
  assert.ok(HONOR_WALL.z + HONOR_WALL.width / 2 <= THANKS_WALL.z - THANKS_WALL.width / 2 - 0.3, 'it runs into the thanks wall');
  assert.ok(HONOR_WALL.z - HONOR_WALL.width / 2 >= FLOOR.minZ + 1, 'it runs into the north-east corner');
});

test('the press-E spot of the honor wall is on the walking plan, in front of the wall, off every aisle and clear of what stands on the floor', () => {
  const stop = STOPS.find((s) => s.name === 'honor wall');
  assert.ok(stop, 'the honor wall has no press-E spot in STOPS');
  const [x, z] = stop.at;
  assert.deepEqual([x, z], HONOR_STAND);
  assert.ok(Math.abs(z - HONOR_WALL.z) < 0.01 && x < HONOR_WALL.x - 1 && x > HONOR_WALL.x - 1.6, 'the spot is not in front of the wall');
  const inside = (b: { minX: number; maxX: number; minZ: number; maxZ: number }) => x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ;
  for (const a of AISLES) assert.ok(!inside(a.box), `the spot stands in the ${a.name}`);
  for (const f of FREESTANDING) {
    assert.ok(!inside(f.box), `the spot is inside the ${f.name}`);
    assert.ok(!(f.box.maxX > x && f.box.minZ < z && f.box.maxZ > z), `the ${f.name} stands between the spot and the wall`);
  }
});

test('a guest at the LAN door can download the trophy to draw', () => {
  // The model the honor wall registers (client/features/honor-wall/assets.ts), under the name Vite builds it as.
  const source = readFileSync(new URL('../src/client/features/honor-wall/assets.ts', import.meta.url), 'utf8');
  const models = [...source.matchAll(/models\/[\w-]+\/([\w-]+)\.glb\?url/g)].map((m) => m[1]);
  assert.deepEqual(models, ['honor-trophy']);
  for (const name of models) assert.ok(lanAsset(`/assets/${name}-Ab12_cd-3.glb`), `${name}: the LAN door refuses it, so a guest sees an empty shelf`);
});

test('a guest at the LAN door sees task names, counts and dates on the wall: no repository, link or branch', () => {
  const c = { lanVisitor: true } as Client;
  // What the office might hand on, with things a future change could put in: none of them may get through.
  const leaky = {
    total: 61, repo: 'PRIVATE_OWNER/PRIVATE_REPO', url: 'https://github.com/PRIVATE_OWNER/PRIVATE_REPO/pull/7',
    weeks: [{ week: '2026-10-05', merged: 6, branch: 'PRIVATE_BRANCH', top: { name: '大厅荣誉墙', count: 3, id: 'h-PRIVATE', repo: 'PRIVATE_REPO' } }, { week: '2026-09-28', merged: 0 }],
    ranking: [{ name: '大厅荣誉墙', count: 3, branch: 'PRIVATE_BRANCH', url: 'https://PRIVATE' }],
    milestones: [{ goal: 100, reached: '2026-10-01', pr: 'PRIVATE_REPO#100' }, { goal: 200 }],
  } as unknown as HonorWall;
  const msg = lanOutput(c, { t: 'honor.wall', wall: leaky });
  assert.ok(msg && msg.t === 'honor.wall');
  const wall = msg.wall;
  assert.deepEqual(Object.keys(wall).sort(), ['milestones', 'ranking', 'total', 'weeks']);
  assert.deepEqual(wall.weeks.map((w) => Object.keys(w).sort()), [['merged', 'top', 'week'], ['merged', 'week']]);
  assert.deepEqual(Object.keys(wall.weeks[0].top!).sort(), ['count', 'name']);
  assert.deepEqual(wall.ranking.map((r) => Object.keys(r).sort()), [['count', 'name']]);
  assert.deepEqual(wall.milestones.map((m) => Object.keys(m).sort()), [['goal', 'reached'], ['goal']]);
  assert.doesNotMatch(JSON.stringify(msg), /PRIVATE|github|pull/);
  // Arriving in the lobby, the same.
  const view = { floor: HONOR_FLOOR, workers: [], plan: { wing: 0, labels: {}, table: undefined }, honor: leaky } as never;
  const enter = lanOutput(c, { t: 'floor.enter', peers: [], ...(view as object) } as ServerMsg) as { honor?: HonorWall };
  assert.deepEqual(enter.honor, wall);
});

test('in the herdr office the wall reads the watched repositories through gh, and the boss and a guest at the LAN door see the same names and counts', async (t) => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'office-honor-gh-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  // gh answers the merged list with one pull request, a few seconds old, on 阿岩's branch, and logs what it was asked.
  const merged = [{ number: 7, title: 'PRIVATE_TITLE', headRefName: 'feat/阿岩-private-PRIVATE_BRANCH', mergedAt: new Date(Date.now() - 5000).toISOString(), url: 'https://github.com/PRIVATE_OWNER/PRIVATE_REPO/pull/7' }];
  writeFileSync(path.join(home, 'merged.json'), JSON.stringify(merged));
  const gh = path.join(home, 'gh');
  writeFileSync(gh, `#!/bin/sh\necho "$@" >> '${home}/gh.log'\ncase "$*" in\n  *merged*) cat '${home}/merged.json' ;;\n  *) echo '[]' ;;\nesac\n`);
  chmodSync(gh, 0o755);
  const saved = { gh: process.env.AGENT_OFFICE_GH, repos: process.env.AGENT_OFFICE_MERGE_REPOS };
  Object.assign(process.env, { AGENT_OFFICE_GH: gh, AGENT_OFFICE_MERGE_REPOS: 'PRIVATE_OWNER/PRIVATE_REPO' });
  t.after(() => {
    for (const [k, v] of [['AGENT_OFFICE_GH', saved.gh], ['AGENT_OFFICE_MERGE_REPOS', saved.repos]] as const) v === undefined ? delete process.env[k] : (process.env[k] = v);
  });
  const { lanOffice } = await import('./support/lan-visitor-office.js');
  const office = await lanOffice();
  t.after(office.cleanup);
  const connect = async (port: number) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?name=Guest`, { origin: `http://127.0.0.1:${port}` });
    const inbox: any[] = [];
    ws.on('message', (raw) => inbox.push(JSON.parse(raw.toString())));
    t.after(() => ws.terminate());
    const until = async (fn: (m: any) => boolean, what: string) => {
      const end = Date.now() + 5000;
      while (!inbox.some(fn) && Date.now() < end) await new Promise((r) => setTimeout(r, 10));
      const found = inbox.find(fn);
      assert.ok(found, what);
      return found;
    };
    return { inbox, until, welcome: await until((m) => m.t === 'welcome', 'welcomed') };
  };
  // The boss in the lobby sees the wall take the merge in once gh has answered (or finds it there on arriving).
  const boss = await connect(office.port);
  assert.equal(boss.welcome.floor, HONOR_FLOOR);
  const seen = (m: any) => (m.t === 'welcome' && m.honor?.total === 1) || (m.t === 'honor.wall' && m.wall.total === 1);
  const told = await boss.until(seen, 'the boss sees the merge on the wall');
  const wall: HonorWall = told.t === 'welcome' ? told.honor : told.wall;
  // It is 阿岩's, by the branch, under the name over his head.
  const floor = office.floors().find((f) => office.herdr.workers(f).some((w) => w.name === '阿岩'))!;
  const ayan = office.herdr.workers(floor).find((w) => w.name === '阿岩')!;
  assert.deepEqual(wall.weeks[0], { week: wall.weeks[0].week, merged: 1, top: { name: ayan.headLabel?.name || ayan.topic || ayan.name, count: 1 } });
  assert.deepEqual(wall.ranking, [wall.weeks[0].top]);
  // A guest who comes in at the LAN door finds the same wall, and nothing of the pull request behind it.
  const guest = await connect(office.lanPort);
  assert.deepEqual(guest.welcome.honor, wall, 'the guest sees what the boss sees on the wall');
  assert.doesNotMatch(JSON.stringify(guest.inbox), /PRIVATE_REPO|PRIVATE_BRANCH|PRIVATE_TITLE|PRIVATE_OWNER|pull\/7/);
  // gh was only read.
  for (const line of readFileSync(path.join(home, 'gh.log'), 'utf8').trim().split('\n')) assert.match(line, /^(pr list|api )/, line);
});
