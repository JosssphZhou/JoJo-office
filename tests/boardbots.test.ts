import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { githubRepoOf, sortTasks, type BotIssue, type BotPull, type BotTask } from '../src/shared/boardbots.js';
import { BoardBots, RETRY_MS, TTL_MS, type Deps } from '../src/server/boardbots/index.js';
import { rollup } from '../src/server/boardbots/github.js';
import { ProjectFloors } from '../src/server/herdr/projects.js';
import { parseConfig } from '../src/server/linear/config.js';
import { loadConfig } from '../src/server/config.js';
import { startServer } from '../src/server/server.js';
import type { HerdrAgent } from '../src/server/herdr/mapping.js';

const REPO = 'acme/widgets';
const FLOOR = { id: 'herdr-project-x', name: '小部件', repo: 'widgets', git: '/repos/widgets/.git' };
const sha = (n: number) => String(n).padStart(40, 'a');

/** What GitHub's REST API answers for the paths the robots ask, with a log of what was asked. */
function fakeGh(over: Record<string, () => string> = {}) {
  const calls: string[] = [];
  const pulls = [
    { number: 7, title: '修好登录', user: { login: 'ann' }, head: { ref: 'fix/login', sha: sha(1) }, draft: false, updated_at: '2026-10-02T10:00:00Z', html_url: 'https://evil.example/pull/7' },
    { number: 9, title: '草稿', user: { login: 'bo' }, head: { ref: 'wip', sha: sha(2) }, draft: true, updated_at: '2026-10-01T10:00:00Z' },
  ];
  const issues = [
    { number: 3, title: '图标不对', user: { login: 'cy' }, labels: [{ name: 'bug' }], updated_at: '2026-10-02T09:00:00Z' },
    { number: 7, title: '这是一个 PR', pull_request: {}, user: { login: 'ann' }, labels: [], updated_at: '2026-10-02T10:00:00Z' },
  ];
  const run = async (args: string[]) => {
    assert.equal(args[0], 'api', 'the robots only read: every call is `gh api`');
    assert.ok(!args.includes('--method') && !args.includes('-X') && !args.includes('-f') && !args.includes('-F'), 'and only with GET');
    const p = args[1];
    calls.push(p);
    for (const [k, v] of Object.entries(over)) if (p.includes(k)) return v();
    if (p.startsWith(`repos/${REPO}/pulls`)) return JSON.stringify(pulls);
    if (p.startsWith(`repos/${REPO}/issues`)) return JSON.stringify(issues);
    if (p.includes(`commits/${sha(1)}/check-runs`)) return JSON.stringify({ check_runs: [{ status: 'completed', conclusion: 'success' }] });
    if (p.includes(`commits/${sha(2)}/check-runs`)) return JSON.stringify({ check_runs: [{ status: 'completed', conclusion: 'failure' }] });
    if (p.includes('/status')) return JSON.stringify({ state: 'pending', total_count: 0 });
    throw new Error('HTTP 404: Not Found');
  };
  return { run, calls };
}

function bots(over: Partial<Deps> & { gh: Deps['gh'] }, clock = { t: Date.parse('2026-10-02T12:00:00Z') }) {
  const b = new BoardBots({
    project: () => FLOOR,
    tasks: () => ({ configured: false, tasks: [] }),
    remote: async () => `git@github.com:${REPO}.git`,
    now: () => clock.t,
    ...over,
  });
  return { b, clock };
}

const pullsOf = async (b: BoardBots) => (await b.board(FLOOR.id, 'pulls')) as import('../src/shared/boardbots.js').BotBoard<BotPull>;
const issuesOf = async (b: BoardBots) => (await b.board(FLOOR.id, 'issues')) as import('../src/shared/boardbots.js').BotBoard<BotIssue>;

test('a GitHub remote, in any of its spellings, names the repository', () => {
  for (const remote of [`git@github.com:${REPO}.git`, `https://github.com/${REPO}.git`, `https://github.com/${REPO}`, `https://user@github.com/${REPO}/`, `ssh://git@github.com/${REPO}.git`]) assert.equal(githubRepoOf(remote), REPO, remote);
  for (const remote of ['', 'git@gitlab.com:a/b.git', 'https://github.com.evil.example/a/b', 'file:///tmp/a/b', 'https://github.com/a']) assert.equal(githubRepoOf(remote), undefined, remote);
});

test('the PR robot lists the open pull requests of the floor’s repository, with their checks', async () => {
  const gh = fakeGh();
  const { b } = bots({ gh: gh.run });
  const board = await pullsOf(b);
  assert.equal(board.state, 'ok');
  assert.equal(board.source, 'github');
  assert.equal(board.from, REPO);
  assert.equal(board.page, `https://github.com/${REPO}/pulls`);
  assert.deepEqual(board.rows.map((r) => [r.number, r.title, r.author, r.branch, r.draft, r.checks]), [
    [7, '修好登录', 'ann', 'fix/login', false, 'pass'],
    [9, '草稿', 'bo', 'wip', true, 'fail'],
  ]);
  assert.equal(board.rows[0].updatedAt, '2026-10-02T10:00:00Z');
  // The address the page opens is made here from the repository and the number, never taken from GitHub's answer.
  assert.equal(board.rows[0].url, `https://github.com/${REPO}/pull/7`);
});

test('the PR robot reads GitHub once in five minutes, and shows the last list with its age when GitHub limits it', async () => {
  const gh = fakeGh();
  let limited = false;
  const { b, clock } = bots({ gh: (args) => (limited ? Promise.reject(new Error('gh: API rate limit exceeded for user (HTTP 403)')) : gh.run(args)) });
  const first = await pullsOf(b);
  const asked = gh.calls.length;
  assert.ok(asked > 0);
  clock.t += TTL_MS - 1000;
  assert.deepEqual((await pullsOf(b)).rows, first.rows);
  assert.equal(gh.calls.length, asked, 'a page asking again inside five minutes costs no call');

  limited = true;
  clock.t += 2000;
  const again = await pullsOf(b);
  assert.equal(again.state, 'ok', 'a rate limit is not an error on the board');
  assert.equal(again.stale, true);
  assert.equal(again.error, 'rate-limit');
  assert.deepEqual(again.rows, first.rows);
  assert.equal(again.readAt, first.readAt, 'the rows carry the time they were read at');

  // Limited, it is left alone for the next five minutes rather than asked on every page load.
  let asks = 0;
  const { b: b2, clock: c2 } = bots({ gh: async (args) => (asks++, Promise.reject(new Error('API rate limit exceeded'))) });
  assert.equal((await pullsOf(b2)).state, 'failed');
  const before = asks;
  c2.t += 30_000;
  await pullsOf(b2);
  await pullsOf(b2);
  assert.equal(asks, before);
  c2.t += TTL_MS;
  await pullsOf(b2);
  assert.ok(asks > before);
});

test('a failed read with nothing older to show is a failed board, not a thrown error; other failures are tried again after a minute', async () => {
  let asks = 0;
  let broken = true;
  const ok = fakeGh();
  const { b, clock } = bots({ gh: async (args) => (asks++, broken ? Promise.reject(new Error('HTTP 502')) : ok.run(args)) });
  const board = await pullsOf(b);
  assert.deepEqual([board.state, board.rows.length, board.error], ['failed', 0, 'failed']);
  const before = asks;
  await pullsOf(b);
  assert.equal(asks, before);
  broken = false;
  clock.t += RETRY_MS + 1;
  assert.equal((await pullsOf(b)).rows.length, 2);
});

test('without gh, or signed out of it, the robot says it is not connected', async () => {
  const none = bots({ gh: async () => Promise.reject(Object.assign(new Error('spawn gh ENOENT'), { code: 'ENOENT' })) });
  assert.deepEqual([(await pullsOf(none.b)).state, (await pullsOf(none.b)).why], ['unconnected', 'no-gh']);
  const out = bots({ gh: async () => Promise.reject(new Error('To get started with GitHub CLI, please run: gh auth login')) });
  assert.deepEqual([(await pullsOf(out.b)).state, (await pullsOf(out.b)).why], ['unconnected', 'gh-signed-out']);
});

test('the repository comes from the project table’s github line first, then from the project’s origin remote', async () => {
  const gh = fakeGh();
  const seen: string[] = [];
  const fromTable = bots({ gh: gh.run, project: () => ({ ...FLOOR, github: 'acme/widgets' }), remote: async (g) => (seen.push(g), 'git@github.com:other/other.git') });
  assert.equal((await pullsOf(fromTable.b)).from, REPO);
  assert.deepEqual(seen, [], 'the table is believed without asking git');
  const fromGit = bots({ gh: gh.run, remote: async (g) => (seen.push(g), 'https://github.com/acme/widgets.git') });
  assert.equal((await pullsOf(fromGit.b)).from, REPO);
  assert.deepEqual(seen, ['/repos/widgets/.git']);
});

test('a floor with no GitHub repository, or no floor at all, is not connected', async () => {
  const gh = fakeGh();
  for (const kind of ['pulls', 'issues'] as const) {
    const noRemote = bots({ gh: gh.run, remote: async () => '' });
    assert.deepEqual([(await noRemote.b.board(FLOOR.id, kind)).state, (await noRemote.b.board(FLOOR.id, kind)).why], ['unconnected', 'no-repo'], kind);
    const lobby = bots({ gh: gh.run, project: () => ({ id: 'herdr-all', name: '大厅' }) });
    assert.equal((await lobby.b.board('herdr-all', kind)).why, 'no-repo', kind);
    const nothing = bots({ gh: gh.run, project: () => undefined });
    assert.equal((await nothing.b.board('x', kind)).why, 'no-herdr', kind);
  }
  assert.deepEqual(gh.calls, []);
});

test('without Linear the issues robot lists the repository’s open issues, and leaves its pull requests out', async () => {
  const gh = fakeGh();
  const { b } = bots({ gh: gh.run });
  const board = await issuesOf(b);
  assert.equal(board.source, 'github');
  assert.deepEqual(board.rows.map((r) => [r.id, r.title, r.author, r.labels, r.url]), [['#3', '图标不对', 'cy', ['bug'], `https://github.com/${REPO}/issues/3`]]);
});

const rules = parseConfig(JSON.stringify({ today: { label: '今天' }, floors: [{ project: 'Widgets 产品', repos: ['widgets'], labels: [] }] }));
const linearData = {
  organization: { urlKey: 'acme' },
  projects: { nodes: [{ slugId: 'widgets-1234' }] },
  doing: { nodes: [
    { identifier: 'W-2', title: '做登录', url: 'https://linear.app/acme/issue/W-2', updatedAt: '2026-10-02T08:00:00Z', state: { type: 'started' }, labels: { nodes: [] } },
    { identifier: 'W-5', title: '做导出', url: 'https://linear.app/acme/issue/W-5', updatedAt: '2026-10-02T09:00:00Z', state: { type: 'started' }, labels: { nodes: [{ name: '今天' }] } },
  ] },
  today: { nodes: [
    { identifier: 'W-5', title: '做导出', url: 'https://linear.app/acme/issue/W-5', updatedAt: '2026-10-02T09:00:00Z', state: { type: 'started' }, labels: { nodes: [{ name: '今天' }] } },
    { identifier: 'W-8', title: '写说明', url: 'https://linear.app/acme/issue/W-8', updatedAt: '2026-10-01T09:00:00Z', state: { type: 'unstarted' }, labels: { nodes: [{ name: '今天' }] } },
    { identifier: 'W-9', title: '伪造的地址', url: 'https://evil.example/x', updatedAt: '2026-10-01T09:00:00Z', state: { type: 'unstarted' }, labels: { nodes: [{ name: '今天' }] } },
  ] },
};

test('with Linear and a project for the floor, the issues robot lists what is in progress and what has the today label', async () => {
  const gh = fakeGh();
  const queries: string[] = [];
  const post = async (query: string) => (queries.push(query), linearData);
  const { b } = bots({ gh: gh.run, linear: async () => ({ post, config: rules }) });
  const board = await issuesOf(b);
  assert.deepEqual([board.source, board.from, board.page], ['linear', 'Widgets 产品', 'https://linear.app/acme/project/widgets-1234']);
  assert.deepEqual(board.rows.map((r) => [r.id, !!r.today, !!r.doing]), [['W-5', true, true], ['W-8', true, false], ['W-2', false, true]]);
  assert.ok(queries.every((q) => !/mutation/i.test(q)), 'only queries');
  assert.deepEqual(gh.calls, [], 'GitHub is not asked when Linear answers');
});

test('a floor the whiteboard rules do not know, a machine with no Linear key, or a Linear that cannot be read, falls back to GitHub issues', async () => {
  const gh = fakeGh();
  const unknown = bots({ gh: gh.run, linear: async () => ({ post: async () => linearData, config: parseConfig('{"floors":[]}') }) });
  assert.equal((await issuesOf(unknown.b)).source, 'github');
  const keyless = bots({ gh: gh.run, linear: async () => undefined });
  assert.equal((await issuesOf(keyless.b)).source, 'github');
  const down = bots({ gh: gh.run, linear: async () => ({ post: async () => Promise.reject(new Error('Linear 500')), config: rules }) });
  assert.equal((await issuesOf(down.b)).source, 'github');
});

// The whiteboard rules said nothing about a floor, and the issues robot used to go straight to GitHub.
test('with no whiteboard rule for the floor, the project table’s linear_project names its Linear project, and a whiteboard rule still comes first', async () => {
  const gh = fakeGh();
  const asked: string[] = [];
  const post = async (_q: string, vars: Record<string, any>) => (asked.push(vars.name), linearData);
  const none = parseConfig('{"floors":[]}');
  const fromTable = bots({ gh: gh.run, project: () => ({ ...FLOOR, linear: '表里的项目' }), linear: async () => ({ post, config: none }) });
  const board = await issuesOf(fromTable.b);
  assert.deepEqual([board.source, board.from], ['linear', '表里的项目']);
  assert.deepEqual(asked, ['表里的项目']);
  const both = bots({ gh: gh.run, project: () => ({ ...FLOOR, linear: '表里的项目' }), linear: async () => ({ post, config: rules }) });
  assert.equal((await issuesOf(both.b)).from, 'Widgets 产品');
  // Neither names a project: GitHub. A project line with no Linear key on this machine also ends at GitHub.
  const neither = bots({ gh: gh.run, linear: async () => ({ post, config: none }) });
  assert.equal((await issuesOf(neither.b)).source, 'github');
  const keyless = bots({ gh: gh.run, project: () => ({ ...FLOOR, linear: '表里的项目' }), linear: async () => undefined });
  assert.equal((await issuesOf(keyless.b)).source, 'github');
  assert.deepEqual(gh.calls.filter((c) => c.includes('pulls')), []);
});

test('Linear limiting the office shows the last list with its age too', async () => {
  const gh = fakeGh();
  let limited = false;
  const { b, clock } = bots({ gh: gh.run, linear: async () => ({ post: async () => (limited ? Promise.reject(new Error('Linear 429: rate limited')) : linearData), config: rules }) });
  const first = await issuesOf(b);
  limited = true;
  clock.t += TTL_MS + 1;
  const again = await issuesOf(b);
  assert.deepEqual([again.source, again.stale, again.error, again.readAt], ['linear', true, 'rate-limit', first.readAt]);
  assert.deepEqual(again.rows, first.rows);
});

const task = (name: string, stage: BotTask['stage'], startedAt: number): BotTask => ({ workerId: `h-${name}`, worker: name, name, stage, startedAt });

test('the queue robot lists the floor’s dispatched tasks, still-working ones first, and is not connected when the office is told nowhere', async () => {
  const none = bots({ gh: fakeGh().run });
  const off = await none.b.board(FLOOR.id, 'queue');
  assert.deepEqual([off.state, off.why], ['unconnected', 'no-dispatch']);
  const tasks = [task('旧的', 'merged', 1), task('新的', 'working', 3), task('交回的', 'returned', 5), task('更早的', 'working', 2), task('卡住的', 'blocked', 4)];
  const on = bots({ gh: fakeGh().run, tasks: () => ({ configured: true, tasks }) });
  const board = await on.b.board(FLOOR.id, 'queue');
  assert.equal(board.state, 'ok');
  assert.deepEqual((board.rows as BotTask[]).map((t) => t.name), ['新的', '更早的', '卡住的', '交回的', '旧的']);
  assert.deepEqual(sortTasks(tasks).map((t) => t.stage), ['working', 'working', 'blocked', 'returned', 'merged']);
});

test('the checks of a commit: any failure fails, anything still running is pending, nothing at all is none', () => {
  const run = (status: string, conclusion: string | null = null) => ({ status, conclusion });
  assert.equal(rollup([run('completed', 'success'), run('completed', 'skipped')], undefined), 'pass');
  assert.equal(rollup([run('completed', 'success'), run('completed', 'failure')], undefined), 'fail');
  assert.equal(rollup([run('completed', 'success'), run('in_progress')], undefined), 'pending');
  assert.equal(rollup([], undefined), 'none');
  assert.equal(rollup([], { state: 'pending', total_count: 0 }), 'none');
  assert.equal(rollup([], { state: 'failure', total_count: 2 }), 'fail');
  assert.equal(rollup([run('completed', 'success')], { state: 'pending', total_count: 1 }), 'pending');
  assert.equal(rollup([], { state: 'success', total_count: 1 }), 'pass');
});

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim();

test('the project table’s github line and the project’s shared git folder reach the floor', async (t) => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'office-bots-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const repo = path.join(home, 'repo');
  mkdirSync(repo);
  git(repo, 'init');
  git(repo, 'remote', 'add', 'origin', 'https://github.com/acme/widgets.git');
  const table = path.join(home, 'projects.toml');
  writeFileSync(table, `[projects.w]\nname = "小部件"\nrepo = "${repo}"\nother_repos = []\ngithub = "acme/gadgets"\nlinear_project = "小部件产品"\n`);
  const agent: HerdrAgent = { pane_id: 'w1:p1', workspace_id: 'w1', name: 'one', cwd: repo };
  const { floors } = await new ProjectFloors(table).group([agent]);
  const floor = floors.find((f) => f.name === '小部件')!;
  assert.equal(floor.github, 'acme/gadgets');
  assert.equal(floor.linear, '小部件产品');
  assert.equal(realpathSync(git(repo, 'rev-parse', '--path-format=absolute', '--git-common-dir')), floor.git);
  // Without a table the floor still has its git folder, and `origin` there names the repository.
  const bare = (await new ProjectFloors(path.join(home, 'none.toml')).group([agent])).floors.find((f) => f.repo === 'repo')!;
  assert.equal(bare.github, undefined);
  assert.equal(git(home, '--git-dir', bare.git!, 'config', '--get', 'remote.origin.url'), 'https://github.com/acme/widgets.git');
});

test('a browser reaches the robots through /boardbots, with the read-only observer in front', async (t) => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'office-bots-e2e-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const repo = path.join(home, 'repo');
  mkdirSync(repo);
  git(repo, 'init');
  git(repo, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--allow-empty', '-m', 'fixture');
  const table = path.join(home, 'projects.toml');
  writeFileSync(table, `[projects.w]\nname = "小部件"\nrepo = "${repo}"\nother_repos = []\ngithub = "${REPO}"\n`);
  // A stand-in for `gh` that answers the pulls and refuses to be used for anything but reading.
  const ghBin = path.join(home, 'gh');
  writeFileSync(ghBin, `#!/bin/sh\n[ "$1" = api ] || exit 9\ncase "$2" in\n*/pulls?*) echo '[{"number":4,"title":"端到端","user":{"login":"zed"},"head":{"ref":"feat/e2e","sha":"${sha(3)}"},"draft":false,"updated_at":"2026-10-02T10:00:00Z"}]';;\n*/check-runs*) echo '{"check_runs":[{"status":"completed","conclusion":"success"}]}';;\n*/status) echo '{"state":"success","total_count":1}';;\n*) exit 1;;\nesac\n`);
  chmodSync(ghBin, 0o755);
  const before = process.env.AGENT_OFFICE_GH;
  process.env.AGENT_OFFICE_GH = ghBin;
  t.after(() => (before === undefined ? delete process.env.AGENT_OFFICE_GH : (process.env.AGENT_OFFICE_GH = before)));
  const port = await new Promise<number>((resolve) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const p = (s.address() as net.AddressInfo).port;
      s.close(() => resolve(p));
    });
  });
  const cfg = loadConfig(['--home', path.join(home, 'state'), '--port', String(port)]);
  cfg.source = 'herdr';
  const agents: HerdrAgent[] = [{ pane_id: 'w1:p1', workspace_id: 'w1', name: 'first', cwd: repo }];
  const office = await startServer(cfg, { publicDir: path.join(home, 'public'), herdr: { pollMs: 100_000, projectsFile: table, eventsFile: path.join(home, 'none'), run: async (args) => {
    if (args[0] === 'agent') return JSON.stringify({ result: { agents } });
    if (args[0] === 'workspace') return JSON.stringify({ result: { workspaces: [{ workspace_id: 'w1', label: 'Task' }] } });
    return 'pane output';
  } } });
  t.after(() => office.shutdown());
  const floor = office.floors().find((f) => f.def.name === '小部件')!;
  const base = `http://127.0.0.1:${port}`;
  const ask = (kind: string, floorId = floor.id) => fetch(`${base}/boardbots?floor=${floorId}&kind=${kind}`);
  const pulls = await (await ask('pulls')).json();
  assert.deepEqual([pulls.state, pulls.from, pulls.rows[0].number, pulls.rows[0].checks, pulls.rows[0].url], ['ok', REPO, 4, 'pass', `https://github.com/${REPO}/pull/4`]);
  const queue = await (await ask('queue')).json();
  assert.deepEqual([queue.state, queue.why], ['unconnected', 'no-dispatch']);
  assert.equal((await ask('merge')).status, 400);
  assert.equal((await ask('pulls', 'no-such-floor')).status, 404);
  // The observer still shuts everything that writes.
  assert.equal((await fetch(`${base}/boardbots?floor=${floor.id}&kind=pulls`, { method: 'POST' })).status, 403);
});

test('the Task queue robot lists the tasks registered for the floor’s employees, with their stage and start time', async (t) => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'office-bots-queue-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const root = path.join(home, 'handoffs');
  const dir = path.join(root, '做登录');
  mkdirSync(dir, { recursive: true });
  const taskfile = path.join(dir, '任务书.md');
  writeFileSync(taskfile, '# 做登录\n');
  const book = path.join(home, 'watch.json');
  writeFileSync(book, JSON.stringify({ ann: { name: 'ann', pane_id: 'w:p1', session_id: 's1', taskfile, registered_at: '2026-10-03T00:30:06+08:00' } }));
  const agents = [
    { name: 'ann', pane_id: 'w:p1', workspace_id: 'w', agent: 'claude', agent_status: 'working', agent_session: { value: 's1' } },
    { name: 'bo', pane_id: 'w:p2', workspace_id: 'w', agent: 'claude', agent_status: 'idle', agent_session: { value: 's2' } },
  ];
  const port = await new Promise<number>((resolve) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const p = (s.address() as net.AddressInfo).port;
      s.close(() => resolve(p));
    });
  });
  const cfg = loadConfig(['--home', path.join(home, 'state'), '--port', String(port)]);
  cfg.source = 'herdr';
  const office = await startServer(cfg, { publicDir: path.join(home, 'public'), herdr: { pollMs: 100_000, eventsFile: path.join(home, 'none'), details: { book, roots: [root], session: async () => undefined }, run: async (args) => {
    if (args[0] === 'agent') return JSON.stringify({ result: { agents } });
    if (args[0] === 'workspace') return JSON.stringify({ result: { workspaces: [{ workspace_id: 'w', label: 'Task' }] } });
    return '';
  } } });
  t.after(() => office.shutdown());
  const floor = office.floors().find((f) => office.herdr.workers(f).length)!;
  const ask = async () => (await (await fetch(`http://127.0.0.1:${port}/boardbots?floor=${floor.id}&kind=queue`)).json()) as import('../src/shared/boardbots.js').BotBoard<BotTask>;
  const first = await ask();
  assert.equal(first.state, 'ok');
  assert.deepEqual(first.rows.map((r) => [r.worker, r.name, r.stage, r.startedAt]), [['ann', '做登录', 'working', Date.parse('2026-10-03T00:30:06+08:00')]], 'bo has no task, so he is not in the list');
  assert.equal(first.rows[0].workerId, office.herdr.workers(floor).find((w) => w.name === 'ann')!.id);
  writeFileSync(path.join(dir, '交回.md'), '状态：已交回\n');
  await office.herdr.refresh();
  assert.equal((await ask()).rows[0].stage, 'returned');
});
