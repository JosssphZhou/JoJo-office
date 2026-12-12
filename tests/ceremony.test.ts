import test from 'node:test';
import assert from 'node:assert/strict';
import type { ServerMsg } from '../src/shared/protocol.js';
import { startCeremony } from '../src/server/herdr/ceremony.js';
import { bannerTitle, freshMerges, githubRepos, matchWorker, parseMergedPrs } from '../src/server/herdr/mergematch.js';
import { testVerdict } from '../src/server/herdr/testresult.js';

const state = (text: string) => testVerdict(text)?.state;

test('failed test runs are recognised by the summary the runner prints', () => {
  assert.equal(state(' Test Files  1 failed | 2 passed (3)\n      Tests  2 failed | 8 passed (10)'), 'failed'); // vitest
  assert.equal(state('Tests:       1 failed, 4 passed, 5 total'), 'failed'); // jest
  assert.equal(state('test result: FAILED. 3 passed; 1 failed; 0 ignored'), 'failed'); // cargo
  assert.equal(state('error: test failed, to rerun pass `--lib`'), 'failed');
  assert.equal(state('=========== 1 failed, 12 passed in 0.52s ==========='), 'failed'); // pytest
  assert.equal(state('FAILED tests/test_a.py::test_b - assert 1 == 2'), 'failed');
  assert.equal(state('ℹ tests 20\nℹ pass 18\nℹ fail 2'), 'failed'); // node --test
  assert.equal(state('# fail 3'), 'failed');
  assert.equal(state('--- FAIL: TestSum (0.00s)'), 'failed'); // go
  assert.equal(state('npm ERR! Test failed.  See above for more details.'), 'failed');
});

test('passing runs are recognised too, and zero failures is not a failure', () => {
  assert.equal(state('test result: ok. 4 passed; 0 failed; 0 ignored'), 'passed');
  assert.equal(state(' Test Files  3 passed (3)\n      Tests  10 passed (10)'), 'passed');
  assert.equal(state('Tests:       5 passed, 5 total'), 'passed');
  assert.equal(state('============ 12 passed in 0.31s ============'), 'passed');
  assert.equal(state('ℹ pass 20\nℹ fail 0'), 'passed');
  assert.equal(state('ok  \texample.com/pkg\t0.004s'), 'passed');
});

test('the last summary on the screen is the one that counts, colors and all', () => {
  const red = '\x1b[31m Tests  1 failed | 4 passed (5)\x1b[0m';
  const green = '\x1b[32m Tests  5 passed (5)\x1b[0m';
  assert.equal(state(`${red}\nlots of editing\n${green}`), 'passed');
  assert.equal(state(`${green}\nmore editing\n${red}`), 'failed');
  assert.match(testVerdict(`${red}\n`)!.summary, /^Tests {2}1 failed/);
});

test('talk about tests is not a test result', () => {
  assert.deepEqual(testVerdict('# fail 3'), { state: 'failed', summary: '# fail 3' });
  assert.equal(testVerdict('I will run the tests now.\nThe earlier run had 2 failed cases, now fixing.'), undefined);
  assert.equal(testVerdict("  assert.equal(state('test result: FAILED. 3 passed'), 'failed');"), undefined);
  assert.equal(testVerdict('> Tests are failing in CI, 3 failed'), undefined);
  assert.equal(testVerdict(''), undefined);
});

const workers = [
  { id: 'h-fix-1249-dev-codex', name: 'fix-1249-dev-codex', cwd: '/home/me/projects/acme-app' },
  { id: 'h-office-dev', name: 'office-dev', cwd: '/home/me/worktrees/agent-office/feat-herdr-server' },
  { id: 'h-mgr-tools', name: 'mgr-tools', cwd: '/home/me/projects/acme-tools' },
];

test('a merged branch finds the agent working in a worktree of that name', () => {
  assert.equal(matchWorker('feat/herdr-server', 'example-org/agent-office', workers), 'h-office-dev');
});

test('an issue number in the branch finds the agent named for that issue', () => {
  assert.equal(matchWorker('fix/1249-clipboard-hang', 'example-org/acme-app', workers), 'h-fix-1249-dev-codex');
});

test('no agent fits, or two fit equally: nobody gets the firework', () => {
  assert.equal(matchWorker('feat/perf-zh', 'x/y', [{ id: 'a', name: 'perf-one', cwd: '/w/perf-zh' }]), 'a');
  assert.equal(matchWorker('feat/explainer-pipeline', 'example-org/acme-tools', workers), undefined);
  assert.equal(matchWorker('main', 'x/y', workers), undefined);
  const twins = [
    { id: 'a', name: 'perf-one', cwd: '/w/perf-zh' },
    { id: 'b', name: 'perf-two', cwd: '/w/perf-zh' },
  ];
  assert.equal(matchWorker('feat/perf-zh', 'x/y', twins), undefined);
});

test('the banner says what was merged, not the kind of change or the pull request number', () => {
  assert.equal(bannerTitle('修复：剪贴板测试不再卡住 (#1263)'), '剪贴板测试不再卡住');
  assert.equal(bannerTitle('合并：3D 办公室接入 herdr 真实数据'), '3D 办公室接入 herdr 真实数据');
  assert.equal(bannerTitle('Drop a dead handle'), 'Drop a dead handle');
});

test('new merges are the ones not seen yet, oldest first; a bad answer is not an empty one', () => {
  const pr = (number: number, mergedAt: string) => ({ number, title: 't', headRefName: 'b', mergedAt, url: '' });
  const got = freshMerges(new Set([1]), [pr(3, '2026-10-02T10:00:00Z'), pr(1, '2026-10-02T08:00:00Z'), pr(2, '2026-10-02T09:00:00Z')]);
  assert.deepEqual(got.map((p) => p.number), [2, 3]);
  assert.deepEqual(parseMergedPrs('[]'), []);
  assert.equal(parseMergedPrs(''), undefined);
  assert.equal(parseMergedPrs('{"message":"rate limited"}'), undefined);
});

test('the repos to watch are the github lines of the project table', () => {
  const toml = '[projects.a]\ngithub = "o/one"\n[projects.b]\n  github = "o/two"\ngithub_x = "no"\nlinear_project = "x"\n';
  assert.deepEqual(githubRepos(toml), ['o/one', 'o/two']);
});

test('the office announces a merge made after it started, once, with the agent who made it', async () => {
  const sent: ServerMsg[] = [];
  let merged = [{ number: 1, title: '旧的', headRefName: 'old', mergedAt: '2026-10-01T00:00:00Z', url: 'u1' }];
  const c = startCeremony({ broadcast: (m) => sent.push(m) }, { repos: ['o/agent-office'], gh: async () => JSON.stringify(merged), mergePollMs: 20 });
  c.track('h-office-dev', { name: 'office-dev', cwd: '/w/agent-office/feat-fireworks' });
  await new Promise((r) => setTimeout(r, 80));
  assert.deepEqual(sent, [], 'history is not replayed');
  merged = [...merged, { number: 2, title: '新增：烟花 (#2)', headRefName: 'feat/fireworks', mergedAt: '2026-10-02T10:00:00Z', url: 'u2' }];
  await new Promise((r) => setTimeout(r, 120));
  c.stop();
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0], { t: 'merge.celebrate', repo: 'o/agent-office', number: 2, title: '烟花', branch: 'feat/fireworks', url: 'u2', workerId: 'h-office-dev', mergedAt: Date.parse('2026-10-02T10:00:00Z') });
});

test('a red test run is sent when it changes, again while it stays red, and clears on the next pass', async () => {
  const sent: ServerMsg[] = [];
  const c = startCeremony({ broadcast: (m) => sent.push(m) }, { repos: [], gh: async () => '', resendMs: 600 });
  c.screen('h-a', 'nothing to see');
  c.screen('h-a', ' Tests  1 failed | 2 passed (3)');
  c.screen('h-a', ' Tests  1 failed | 2 passed (3)');
  assert.deepEqual(sent, [{ t: 'tests.state', workerId: 'h-a', state: 'failed', summary: 'Tests  1 failed | 2 passed (3)' }]);
  await new Promise((r) => setTimeout(r, 2300));
  assert.ok(sent.length >= 2, 'a red agent is announced again for pages that open later');
  c.screen('h-a', ' Tests  3 passed (3)');
  assert.equal((sent.at(-1) as { state: string }).state, 'passed');
  c.stop();
});
