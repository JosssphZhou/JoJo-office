// The work boards on the north wall (server/workboards/, http/routes/workboards.ts): the boss (a signed-in
// browser, or the office's own page on this machine) reads this machine's task folders and deploy record through
// the real route, a visitor gets the demo boards or nothing and not one real task name, and a task that went live
// leaves the in-progress board for the live one, which says where it came from.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, utimesSync, symlinkSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import { loadConfig } from '../src/server/config.js';
import { startServer } from '../src/server/server.js';
import { NO_FEATURES } from '../src/shared/features.js';
import type { WorkBoards } from '../src/shared/workboards.js';
import { parseAsks } from '../src/server/workboards/read.js';

const freePort = () => new Promise<number>((resolve) => {
  const s = net.createServer();
  s.listen(0, '127.0.0.1', () => {
    const port = (s.address() as net.AddressInfo).port;
    s.close(() => resolve(port));
  });
});

const REAL = ['看板接真数据', '列表键盘筛选', '示例站点是否发布', '办公室接手', '首页布局改版', '外部示例任务'];

async function office(t: TestContext) {
  const home = mkdtempSync(path.join(os.tmpdir(), 'workboards-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const managers = path.join(home, 'managers');
  const handoffs = path.join(home, 'handoffs');
  mkdirSync(handoffs, { recursive: true });
  const task = async (project: string, name: string, status: string, at: number) => {
    const dir = path.join(managers, project, '任务', name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, '任务书.md'), `# ${name}\n`);
    writeFileSync(path.join(dir, '交回.md'), `状态：${status}\n\n正文\n`);
    utimesSync(dir, at / 1000, at / 1000);
    // startOf prefers birth time: give each fixture a distinct creation time too.
    await new Promise((resolve) => setTimeout(resolve, 5));
    return dir;
  };
  const now = Date.now();
  await task('3D 办公室', '早就做完', '已交回', now - 9000_000);
  await task('3D 办公室', '列表键盘筛选', '进行中', now - 7200_000);
  await task('3D 办公室', '办公室接手', '待决策', now - 5000_000);
  await task('3D 办公室', '看板接真数据', '进行中', now - 3600_000);
  await task('acme', '首页布局改版', '进行中', now - 1800_000);
  // A task folder that is a link to somewhere else is passed over, whatever it says.
  const outside = path.join(home, 'outside');
  mkdirSync(outside);
  writeFileSync(path.join(outside, '交回.md'), '状态：进行中\n');
  symlinkSync(outside, path.join(managers, '3D 办公室', '任务', '外部示例任务'));
  writeFileSync(path.join(handoffs, '老板回来要问.md'), '# 老板回来要问的事\n\n最后整理：今天\n\n1. 示例站点是否发布（合并了两条）：推荐先试\n2. ~~已经问过的事~~：不再问\n3. 头顶标签现网效果：等他回\n\n不再问的：\n- 别的事\n');
  const repo = path.join(home, 'repo');
  const env = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
  execFileSync('git', ['init', '-q', repo], { env });
  for (const subject of ['新增：很早的一次上线（附带说明）；顺手整理', '合并：列表的键盘筛选，含快捷键']) execFileSync('git', ['-C', repo, 'commit', '-q', '--allow-empty', '-m', subject], { env });
  const sha = execFileSync('git', ['-C', repo, 'rev-parse', 'HEAD'], { env }).toString().trim();
  const deployed = path.join(home, 'deployed');
  writeFileSync(deployed, sha + '\n');
  Object.assign(process.env, { AGENT_OFFICE_TASK_ROOTS: `${handoffs}:${managers}`, AGENT_OFFICE_DEPLOYED: deployed, AGENT_OFFICE_DEPLOY_REPO: repo });
  const cfg = loadConfig(['--home', path.join(home, 'state'), '--host', '127.0.0.1', '--port', String(await freePort()), '--password', 'workboards-test-only']);
  cfg.source = 'herdr';
  const publicDir = path.join(home, 'public');
  mkdirSync(publicDir);
  writeFileSync(path.join(publicDir, 'index.html'), '<!doctype html><title>看板测试</title>');
  const lanPort = await freePort();
  const server = await startServer(cfg, {
    publicDir,
    features: { ...NO_FEATURES, workBoards: true },
    lanVisitor: { port: lanPort, host: '127.0.0.1' },
    herdr: { pollMs: 100000, projectsFile: path.join(home, 'none.toml'), eventsFile: path.join(home, 'events.jsonl'), details: { book: '', roots: [], session: async () => undefined }, room: { roots: [], book: '', inbox: '' }, owl: { enabled: false, book: '' }, pulls: async () => [], branchOf: async () => undefined, act: async () => ({ ok: false, out: '' }), run: async (args) => (args[0] === 'agent' ? JSON.stringify({ result: { agents: [] } }) : '{}') },
  });
  t.after(() => server.shutdown());
  const base = `http://127.0.0.1:${cfg.port}`;
  const signIn = async () => {
    const key = server.signInLink().split('key=')[1];
    const res = await fetch(base + '/api/link', { method: 'POST', headers: { origin: base, 'content-type': 'application/json' }, body: JSON.stringify({ key }) });
    assert.equal(res.status, 200);
    return res.headers.get('set-cookie')!.split(';')[0];
  };
  const boards = async (cookie?: string, headers: Record<string, string> = {}, at = base) => {
    const res = await fetch(at + '/workboards', { headers: { ...(cookie ? { cookie } : {}), ...headers } });
    return { status: res.status, text: await res.text() };
  };
  /** A visitor in through the LAN entrance, holding visitor cookie `token`. */
  const lanVisitor = async (token: string) => {
    const lan = `127.0.0.1:${lanPort}`;
    const ws = new WebSocket(`ws://${lan}/ws?name=guest`, { origin: `http://${lan}`, headers: { cookie: `office-visitor-${lanPort}=${token}` } });
    t.after(() => ws.terminate());
    await new Promise<void>((resolve, reject) => {
      ws.on('message', (raw) => JSON.parse(raw.toString()).t === 'welcome' && resolve());
      ws.once('error', reject);
    });
  };
  return { base, port: cfg.port, lanBase: `http://127.0.0.1:${lanPort}`, boards, signIn, lanVisitor };
}

test('a signed-in browser reads the task folders and the deploy record; a task that went live moves across', async (t) => {
  const f = await office(t);
  const got = await f.boards(await f.signIn());
  assert.equal(got.status, 200);
  const b = JSON.parse(got.text) as WorkBoards;
  assert.equal(b.demo, undefined);
  // The boss's list first, struck-through items left out; then the managers' decisions.
  assert.deepEqual(b.decisions.map((c) => c.title), ['示例站点是否发布', '头顶标签现网效果', '办公室接手']);
  // In progress, newest first: the one that went live is gone from it, and the linked folder never shows.
  assert.deepEqual(b.doing.map((c) => c.title), ['首页布局改版', '看板接真数据']);
  // Each live card says the subject after its kind, up to its first comma or semicolon, without its brackets.
  assert.deepEqual(b.shipped.map((c) => c.title), ['列表的键盘筛选', '很早的一次上线']);
  assert.ok(b.shipped[0].from, 'the live card names the task it came out of');
  assert.equal(b.shipped[1].from, undefined);
  assert.ok(!got.text.includes('外部示例任务'));
});

test('the office\'s own page on this machine is the boss\'s and reads the real boards', async (t) => {
  const f = await office(t);
  const got = await f.boards();
  assert.equal(got.status, 200);
  assert.equal((JSON.parse(got.text) as WorkBoards).demo, undefined);
  assert.ok(got.text.includes('看板接真数据'));
});

test('a visitor gets the demo boards or nothing, and never a real task name', async (t) => {
  const f = await office(t);
  const none = (text: string) => {
    for (const name of [...REAL, '头顶标签现网效果', '列表的键盘']) assert.ok(!text.includes(name), `a visitor must not see ${name}`);
  };
  // The LAN visitor entrance has no route to the boards.
  const lan = await f.boards(undefined, {}, f.lanBase);
  assert.equal(lan.status, 403);
  none(lan.text);
  // A request passed on by a proxy is not this machine's page, and isn't signed in: no boards.
  const forwarded = await f.boards(undefined, { 'x-forwarded-for': '192.0.2.1' });
  assert.notEqual(forwarded.status, 200);
  none(forwarded.text);
  // The visitor cookie of a visitor's connection gets the demo, even on this machine, even signed in.
  const token = 'ab'.repeat(24);
  await f.lanVisitor(token);
  for (const cookie of [`office-visitor-${f.port}=${token}`, `office-visitor-${f.port}=${token}; ${await f.signIn()}`]) {
    for (const headers of [{}, { 'accept-language': 'zh-CN' }]) {
      const got = await f.boards(cookie, headers);
      assert.equal(got.status, 200);
      const b = JSON.parse(got.text) as WorkBoards;
      assert.equal(b.demo, true);
      assert.ok(b.doing.length && b.shipped.length && b.decisions.length);
      none(got.text);
    }
  }
});

test('the boss list keeps only the numbered items still to ask, each as its first clause', () => {
  assert.deepEqual(parseAsks('# 标题\n\n1. 图标是否清晰：22:38 上线\n2. 发布示例工具：要定\n3. 示例页面的三个问题（谁在等我）是不是最想知道的。推荐\n4. 已问：别再问\n   续行\n\n不再问：\n5. 不算\n'), ['图标是否清晰', '发布示例工具', '示例页面的三个问题是不是最想知道的']);
  // A time in brackets has a colon of its own: the title is what comes before the item's colon, not the time's.
  assert.deepEqual(parseAsks('0. example-cli 公开（10-04 00:30 示例发布会议）：示例团队在准备安装包。要定：仓库名\n'), ['example-cli 公开']);
});

test('a live commit that names only a branch goes up as the task it was for, never as the branch', async (t) => {
  const { WorkBoardsSource } = await import('../src/server/workboards/index.js');
  const home = mkdtempSync(path.join(os.tmpdir(), 'workboards-branch-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const env = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
  const repo = path.join(home, 'repo');
  const g = (...args: string[]) => execFileSync('git', ['-C', repo, ...args], { env }).toString().trim();
  execFileSync('git', ['init', '-q', '-b', 'main', repo], { env });
  g('commit', '-q', '--allow-empty', '-m', '新增：别的事');
  g('checkout', '-q', '-b', 'feat/boss-herdr-api');
  g('commit', '-q', '--allow-empty', '-m', '修复：示例终端的字号最小 8 号');
  g('checkout', '-q', 'main');
  g('commit', '-q', '--allow-empty', '-m', '新增：主干上的另一件事');
  g('checkout', '-q', 'feat/boss-herdr-api');
  g('merge', '-q', '--no-ff', '-m', '上线前合并最新 main：feat/boss-herdr-api', 'main');
  const deployed = path.join(home, 'deployed');
  writeFileSync(deployed, g('rev-parse', 'HEAD') + '\n');
  g('checkout', '-q', '--detach');

  const managers = path.join(home, 'managers');
  const task = (name: string, brief: string, handoff: string) => {
    const dir = path.join(managers, '3D 办公室', '任务', name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, '任务书.md'), brief);
    writeFileSync(path.join(dir, '交回.md'), handoff);
  };
  const shipped = async () => (await new WorkBoardsSource({ roots: [managers], deployed, repo }).read()).shipped[0].title;

  // Nothing names it: the branch's own newest Chinese commit, said as a live card says it.
  assert.equal(await shipped(), '示例终端的字号最小 8 号');
  // Checked out in a worktree with a Chinese name: that name.
  g('worktree', 'add', '-q', path.join(home, '示例终端接口'), 'feat/boss-herdr-api');
  assert.equal(await shipped(), '示例终端接口');
  // A task folder names it: the one whose handoff did first, not a later report about it, nor one naming a branch it is the start of.
  task('示例终端功能', '# 示例终端功能\n', '状态：已交回\n\n联调完（feat/boss-herdr-api 24e00ad）\n');
  await new Promise((r) => setTimeout(r, 20));
  task('验收分三层', '# 验收\n', '状态：进行中\n\n看板显示分支名 feat/boss-herdr-api。\n');
  task('前端那半', '# 前端\n\n分支 feat/boss-herdr\n', '状态：已交回\n');
  assert.equal(await shipped(), '示例终端功能');
});
