import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type { BotPull } from '../src/shared/boardbots.js';
import { loadConfig } from '../src/server/config.js';
import { startServer } from '../src/server/server.js';
import { DeskPrs, RETAIN_MS, branchOfDir, type FloorPulls } from '../src/server/herdr/pr-desk.js';
import type { MergedPr } from '../src/server/herdr/mergematch.js';
import { shownPr } from '../src/shared/status.js';
import { setLanguage } from '../src/client/i18n/index.js';
import { chipFor } from '../src/client/world/character/worker-badges.js';
import { prText } from '../src/client/shared/pr-label.js';
import { pullUrlOf } from '../src/client/features/staffcard/pr-tag.js';
import type { WorkerInfo } from '../src/shared/protocol.js';

const REPO = 'acme/widgets';
const pull = (number: number, branch: string, over: Partial<BotPull> = {}): BotPull => ({ number, title: `PR ${number}`, author: 'ann', branch, draft: false, checks: 'pass', updatedAt: '', url: '', ...over });

/** The desks' view of a repository, with the clock and the two lists in the test's hands. */
function fixture(branches: Record<string, string | undefined>) {
  const clock = { t: Date.parse('2026-10-02T12:00:00Z') };
  const open: { list: FloorPulls | undefined } = { list: { repo: REPO, pulls: [], readAt: clock.t } };
  const merged: { list: { list: MergedPr[]; readAt: number } | undefined } = { list: undefined };
  const prs = new DeskPrs({ pulls: async () => open.list, merged: () => merged.list, branchOf: (cwd) => branches[cwd], now: () => clock.t });
  const desks = Object.keys(branches).map((cwd, i) => ({ id: `h-${i}`, floor: 'f', cwd }));
  const look = async () => {
    prs.track(desks);
    await new Promise((r) => setImmediate(r));
  };
  const setOpen = (pulls: BotPull[]) => (open.list = { repo: REPO, pulls, readAt: clock.t });
  const setMerged = (list: MergedPr[]) => (merged.list = { list, readAt: clock.t });
  return { prs, clock, look, setOpen, setMerged, id: (cwd: string) => `h-${Object.keys(branches).indexOf(cwd)}` };
}
const mergedPr = (number: number, headRefName: string, at: number): MergedPr => ({ number, title: 't', headRefName, mergedAt: new Date(at).toISOString(), url: '' });

test('the pull request whose branch an employee\'s pane is on is his, with its state and checks; a pane on another branch or on main has none', async () => {
  const f = fixture({ '/w/login': 'fix/login', '/w/draft': 'wip', '/w/none': 'feat/other', '/w/main': 'main', '/w/outside': undefined });
  f.setOpen([pull(7, 'fix/login', { checks: 'fail' }), pull(9, 'wip', { draft: true, checks: 'pending' }), pull(11, 'main')]);
  await f.look();
  assert.deepEqual(f.prs.of(f.id('/w/login')), { number: 7, url: `https://github.com/${REPO}/pull/7`, state: 'open', checks: 'fail' });
  assert.deepEqual([f.prs.of(f.id('/w/draft'))?.state, f.prs.of(f.id('/w/draft'))?.checks], ['draft', 'pending']);
  for (const cwd of ['/w/none', '/w/main', '/w/outside']) assert.equal(f.prs.of(f.id(cwd)), undefined, cwd);
});

test('two employees in one worktree both show its pull request; a branch whose name only looks like another does not match', async () => {
  const f = fixture({ '/w/a': 'feat/search', '/w/a/sub': 'feat/search', '/w/b': 'feat/search-page' });
  f.setOpen([pull(3, 'feat/search')]);
  await f.look();
  assert.equal(f.prs.of(f.id('/w/a'))?.number, 3);
  assert.equal(f.prs.of(f.id('/w/a/sub'))?.number, 3);
  assert.equal(f.prs.of(f.id('/w/b')), undefined);
});

test('a pull request that merges changes to merged, stays for a while, then goes; a pane that has moved to another branch drops it at once', async () => {
  const branches: Record<string, string | undefined> = { '/w/login': 'fix/login' };
  const f = fixture(branches);
  f.setOpen([pull(7, 'fix/login')]);
  await f.look();
  assert.equal(f.prs.of(f.id('/w/login'))?.state, 'open');
  // It merges: the open list no longer has it, and the merged list (read a little later) does.
  f.clock.t += 60_000;
  f.setOpen([]);
  f.setMerged([mergedPr(7, 'fix/login', f.clock.t - 5_000)]);
  await f.look();
  assert.deepEqual([f.prs.of(f.id('/w/login'))?.number, f.prs.of(f.id('/w/login'))?.state], [7, 'merged']);
  f.clock.t += RETAIN_MS - 10_000;
  assert.equal(f.prs.of(f.id('/w/login'))?.state, 'merged');
  f.clock.t += 20_000;
  assert.equal(f.prs.of(f.id('/w/login')), undefined, 'merged long enough ago');
  // Back in time: it is shown while the branch is the pane's, and not after it checks out another.
  f.clock.t -= 20_000;
  branches['/w/login'] = 'feat/next';
  assert.equal(f.prs.of(f.id('/w/login')), undefined);
});

test('a pull request that leaves the open list stays open until the merge list has been read since; then it is closed, for a while', async () => {
  const f = fixture({ '/w/login': 'fix/login' });
  f.setOpen([pull(7, 'fix/login')]);
  f.setMerged([]);
  await f.look();
  // Gone from the open list at 12:05. The merge list was read at 12:00 and has not been again: it may yet turn out merged.
  f.clock.t += 5 * 60_000;
  f.setOpen([]);
  await f.look();
  assert.equal(f.prs.of(f.id('/w/login'))?.state, 'open');
  // The merge list is read again, and does not have it: closed.
  f.clock.t += 30_000;
  f.setMerged([]);
  assert.equal(f.prs.of(f.id('/w/login'))?.state, 'closed');
  f.clock.t += RETAIN_MS - 1_000;
  assert.equal(f.prs.of(f.id('/w/login'))?.state, 'closed');
  f.clock.t += 2_000;
  assert.equal(f.prs.of(f.id('/w/login')), undefined);
});

test('a merge older than the time it is shown for is not taken for a close, and when the PR robot cannot read, the employees keep what they showed', async () => {
  const f = fixture({ '/w/login': 'fix/login' });
  f.setOpen([pull(7, 'fix/login')]);
  await f.look();
  f.clock.t += 5 * 60_000;
  f.setOpen([]);
  f.setMerged([mergedPr(7, 'fix/login', f.clock.t - 1_000)]);
  await f.look();
  f.clock.t += RETAIN_MS + 1_000;
  f.setMerged([mergedPr(7, 'fix/login', f.clock.t - RETAIN_MS - 1_000)]);
  assert.equal(f.prs.of(f.id('/w/login')), undefined, 'merged, shown for as long as it stays, then nothing: never "closed"');
  const g = fixture({ '/w/x': 'feat/x' });
  g.setOpen([pull(2, 'feat/x')]);
  await g.look();
  const open = g.prs.of(g.id('/w/x'));
  assert.equal(open?.state, 'open');
  g.clock.t += 10 * 60_000;
  g.setOpen([]);
  await g.look();
  assert.deepEqual(g.prs.of(g.id('/w/x')), open, 'still open as it was: the merge list has not been read since, so nobody can say');
});

test('the branch of a folder is read from its git folder, in a worktree and from a folder inside it, and a detached HEAD has none', (t) => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'office-branch-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=F', '-c', 'user.email=f@example.invalid', ...args], { cwd, stdio: 'pipe' }).toString().trim();
  const main = path.join(home, 'main');
  mkdirSync(main);
  git(main, 'init', '-b', 'main');
  git(main, 'commit', '--allow-empty', '-m', 'x');
  const wt = path.join(home, 'wt');
  git(main, 'worktree', 'add', '-b', 'feat/desk', wt);
  mkdirSync(path.join(wt, 'src', 'deep'), { recursive: true });
  assert.equal(branchOfDir(main), 'main');
  assert.equal(branchOfDir(wt), 'feat/desk');
  assert.equal(branchOfDir(path.join(wt, 'src', 'deep')), 'feat/desk');
  assert.equal(branchOfDir(home), undefined);
  git(wt, 'checkout', '--detach');
  assert.equal(branchOfDir(wt), undefined);
});

test('the client words a pull request by its state and colors it, and only a github.com pull request page is ever opened', () => {
  setLanguage('zh-CN');
  assert.equal(prText({ number: 12, state: 'open', checks: 'none' }), 'PR #12 开着');
  assert.equal(prText({ number: 12, state: 'open', checks: 'fail' }), 'PR #12 开着\u2003检查未通过');
  assert.equal(prText({ number: 12, state: 'merged', checks: 'pass' }), 'PR #12 已合并');
  assert.equal(prText({ number: 12, state: 'draft' }), 'PR #12 草稿');
  assert.equal(prText({ number: 12, state: 'closed' }), 'PR #12 已关闭');
  const w = (url: string, state: 'open' | 'merged' = 'open') => ({ pr: { number: 12, url, state } }) as WorkerInfo;
  assert.equal(pullUrlOf(w(`https://github.com/${REPO}/pull/12`)), `https://github.com/${REPO}/pull/12`);
  for (const bad of ['https://evil.example/acme/widgets/pull/12', `https://github.com.evil.example/${REPO}/pull/12`, `javascript:alert(1)`, `http://github.com/${REPO}/pull/12`, `https://github.com/${REPO}/issues/12`]) assert.equal(pullUrlOf(w(bad)), undefined, bad);
  // Over his head: a herdr employee's pull request is the server's word; the pill says so even while he works.
  const idle = { createdBy: 'herdr', pr: { number: 12, url: '', state: 'merged', checks: 'none' } } as WorkerInfo;
  assert.deepEqual(shownPr(idle, [], []), { number: 12, state: 'merged', checks: 'none' });
  assert.equal(shownPr({ createdBy: 'herdr' } as WorkerInfo, [], []), undefined);
  assert.equal(chipFor('idle', false, shownPr(idle, [], []))[0], 'PR #12 已合并');
});

const freePort = () => new Promise<number>((resolve) => {
  const s = net.createServer();
  s.listen(0, '127.0.0.1', () => {
    const p = (s.address() as net.AddressInfo).port;
    s.close(() => resolve(p));
  });
});

// The whole way: panes in worktrees, the PR robot reading GitHub through a stand-in `gh`, the merge ceremony reading merges, and the
// employee arriving in the browser's message with his pull request on him. Nothing here writes: the stand-in refuses anything but reads.
test('through the office: an employee on a pull request\'s branch is sent with it, one on a merged branch with its merge, the others with none, and GitHub is only read', async (t) => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'office-prdesk-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=F', '-c', 'user.email=f@example.invalid', ...args], { cwd, stdio: 'pipe' }).toString().trim();
  const repo = path.join(home, 'widgets');
  mkdirSync(repo);
  git(repo, 'init', '-b', 'main');
  git(repo, 'commit', '--allow-empty', '-m', 'x');
  const tree = (branch: string) => {
    const dir = path.join(home, branch.replace('/', '-'));
    git(repo, 'worktree', 'add', '-b', branch, dir);
    return dir;
  };
  const dirs = { open: tree('feat/e2e'), merged: tree('feat/done'), none: tree('feat/nobody-opened-one') };
  const table = path.join(home, 'projects.toml');
  writeFileSync(table, `[projects.w]\nname = "小部件"\nrepo = "${repo}"\nother_repos = []\ngithub = "${REPO}"\n`);
  const log = path.join(home, 'gh.log');
  const sha = 'a'.repeat(40);
  const mergedAt = new Date(Date.now() - 60_000).toISOString();
  const ghBin = path.join(home, 'gh');
  writeFileSync(ghBin, `#!/bin/sh
echo "$@" >> '${log}'
case "$1 $2" in
"api repos/${REPO}/pulls?"*) echo '[{"number":4,"title":"端到端","user":{"login":"zed"},"head":{"ref":"feat/e2e","sha":"${sha}"},"draft":false,"updated_at":"2026-10-02T10:00:00Z"}]';;
"api repos/${REPO}/commits/${sha}/check-runs?"*) echo '{"check_runs":[{"status":"completed","conclusion":"failure"}]}';;
"api repos/${REPO}/commits/${sha}/status") echo '{"state":"pending","total_count":0}';;
"pr list") echo '[{"number":5,"title":"做完了","headRefName":"feat/done","mergedAt":"${mergedAt}","url":"https://github.com/${REPO}/pull/5"}]';;
*) exit 9;;
esac
`);
  chmodSync(ghBin, 0o755);
  const saved = { gh: process.env.AGENT_OFFICE_GH, repos: process.env.AGENT_OFFICE_MERGE_REPOS };
  process.env.AGENT_OFFICE_GH = ghBin;
  process.env.AGENT_OFFICE_MERGE_REPOS = REPO;
  t.after(() => {
    for (const [k, v] of [['AGENT_OFFICE_GH', saved.gh], ['AGENT_OFFICE_MERGE_REPOS', saved.repos]] as const) v === undefined ? delete process.env[k] : (process.env[k] = v);
  });
  const port = await freePort();
  const cfg = loadConfig(['--home', path.join(home, 'state'), '--port', String(port)]);
  cfg.source = 'herdr';
  const agents = [
    { pane_id: 'w1:p1', workspace_id: 'w1', name: 'opener', agent: 'claude', agent_status: 'working', cwd: dirs.open },
    { pane_id: 'w1:p2', workspace_id: 'w1', name: 'finisher', agent: 'claude', agent_status: 'idle', cwd: dirs.merged },
    { pane_id: 'w1:p3', workspace_id: 'w1', name: 'bystander', agent: 'claude', agent_status: 'idle', cwd: dirs.none },
    { pane_id: 'w1:p4', workspace_id: 'w1', name: 'at-main', agent: 'claude', agent_status: 'idle', cwd: repo },
  ];
  const office = await startServer(cfg, { publicDir: path.join(home, 'public'), herdr: { pollMs: 100_000, projectsFile: table, eventsFile: path.join(home, 'none'), run: async (args) => {
    if (args[0] === 'agent') return JSON.stringify({ result: { agents } });
    if (args[0] === 'workspace') return JSON.stringify({ result: { workspaces: [{ workspace_id: 'w1', label: 'Task' }] } });
    return '';
  } } });
  t.after(() => office.shutdown());
  const floor = office.floors().find((f) => f.def.name === '小部件')!;
  const prOf = (name: string) => office.herdr.workers(floor).find((w) => w.name === name)!.pr;
  // The first poll starts the reads; the next ones show what they found.
  for (let i = 0; i < 40 && !(prOf('opener') && prOf('finisher')); i++) {
    await new Promise((r) => setTimeout(r, 50));
    await office.herdr.refresh();
  }
  assert.deepEqual(prOf('opener'), { number: 4, url: `https://github.com/${REPO}/pull/4`, state: 'open', checks: 'fail' });
  assert.deepEqual(prOf('finisher'), { number: 5, url: `https://github.com/${REPO}/pull/5`, state: 'merged', checks: 'none' });
  assert.equal(prOf('bystander'), undefined);
  assert.equal(prOf('at-main'), undefined);
  // GitHub was only read: `gh api` GETs and `gh pr list`.
  const asked = readFileSync(log, 'utf8').trim().split('\n').map((l) => l.split(' '));
  assert.ok(asked.length >= 3);
  for (const args of asked) {
    assert.ok(args[0] === 'api' || (args[0] === 'pr' && args[1] === 'list'), args.join(' '));
    assert.ok(!args.some((a) => ['--method', '-X', '-f', '-F', '--field', '--raw-field', 'merge', 'comment', 'close', 'edit', 'create'].includes(a)), args.join(' '));
  }
});
