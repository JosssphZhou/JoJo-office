import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { shapeColumns, columnOf, startOfDay, type LinearNode } from '../src/shared/linear.js';
import { loadConfig, parseConfig, projectFor } from '../src/server/linear/config.js';
import { LinearBoards } from '../src/server/linear/index.js';
import { findKey, tail4 } from '../src/server/linear/key.js';
import { fetchProject, fetchToday } from '../src/server/linear/client.js';

const NOW = Date.parse('2026-10-02T10:00:00+08:00');
const iso = (hoursAgo: number) => new Date(NOW - hoursAgo * 3600_000).toISOString();
let n = 0;
const node = (title: string, stateType: string, o: Partial<LinearNode> = {}): LinearNode => ({
  identifier: `JOS-${++n}`,
  title,
  url: `https://linear.app/x/issue/JOS-${n}`,
  stateType,
  priority: 0,
  createdAt: iso(100),
  updatedAt: iso(10),
  completedAt: stateType === 'completed' ? iso(10) : null,
  ...o,
});
const titles = (cols: ReturnType<typeof shapeColumns>, key: string) => cols.find((c) => c.key === key)!.cards.map((c) => c.title);

test('states land in the three columns, and canceled ones nowhere', () => {
  assert.equal(columnOf('backlog'), 'todo');
  assert.equal(columnOf('unstarted'), 'todo');
  assert.equal(columnOf('triage'), 'todo');
  assert.equal(columnOf('started'), 'doing');
  assert.equal(columnOf('completed'), 'done');
  assert.equal(columnOf('canceled'), null);
  const cols = shapeColumns([node('a', 'backlog'), node('b', 'started'), node('c', 'completed'), node('d', 'canceled')]);
  assert.deepEqual(cols.map((c) => c.label), ['待办', '进行中', '完成']);
  assert.deepEqual([titles(cols, 'todo'), titles(cols, 'doing'), titles(cols, 'done')], [['a'], ['b'], ['c']]);
});

test('closing an issue in Linear moves its card from in progress to done', () => {
  const before = shapeColumns([node('做白板', 'started', { identifier: 'JOS-900' })]);
  assert.deepEqual(titles(before, 'doing'), ['做白板']);
  assert.deepEqual(titles(before, 'done'), []);
  const after = shapeColumns([node('做白板', 'completed', { identifier: 'JOS-900' })]);
  assert.deepEqual(titles(after, 'doing'), []);
  assert.deepEqual(titles(after, 'done'), ['做白板']);
});

test('a card carries its title and its Linear number', () => {
  const [card] = shapeColumns([node('改名', 'started', { identifier: 'JOS-77' })])[1].cards;
  assert.deepEqual(card, { identifier: 'JOS-77', title: '改名', url: card.url });
});

test('a column shows five cards and counts the rest', () => {
  const many = Array.from({ length: 8 }, (_, i) => node(`t${i}`, 'unstarted'));
  const todo = shapeColumns(many)[0];
  assert.equal(todo.cards.length, 5);
  assert.equal(todo.total, 8);
});

test('to do is ordered by priority then age, in progress and done by what moved last', () => {
  const cols = shapeColumns([
    node('none-old', 'backlog', { priority: 0, createdAt: iso(300) }),
    node('low', 'backlog', { priority: 4, createdAt: iso(50) }),
    node('urgent-new', 'backlog', { priority: 1, createdAt: iso(20) }),
    node('urgent-old', 'backlog', { priority: 1, createdAt: iso(90) }),
    node('doing-old', 'started', { updatedAt: iso(30) }),
    node('doing-new', 'started', { updatedAt: iso(2) }),
    node('done-old', 'completed', { completedAt: iso(30) }),
    node('done-new', 'completed', { completedAt: iso(1) }),
  ]);
  assert.deepEqual(titles(cols, 'todo'), ['urgent-old', 'urgent-new', 'low', 'none-old']);
  assert.deepEqual(titles(cols, 'doing'), ['doing-new', 'doing-old']);
  assert.deepEqual(titles(cols, 'done'), ['done-new', 'done-old']);
});

test('done only keeps what was closed since the cut-off', () => {
  const day = startOfDay(NOW);
  const cols = shapeColumns([node('today', 'completed', { completedAt: new Date(day + 3600_000).toISOString() }), node('yesterday', 'completed', { completedAt: new Date(day - 3600_000).toISOString() })], { doneSince: day });
  assert.deepEqual(titles(cols, 'done'), ['today']);
});

const config = parseConfig(JSON.stringify({
  today: { label: '今天', view: '今天' },
  floors: [
    { project: 'Acme App', repos: ['acme-app'], labels: ['acme', 'fix-1'] },
    { project: 'Acme Tools', repos: ['acme-tools', 'acme-dispatch'], labels: ['tools'] },
  ],
}));
test('a config puts each herdr workspace on a Linear project', () => {
  assert.equal(config.today.label, '今天');
  assert.equal(projectFor(config, { label: 'acme main', repo: 'acme-app' }), 'Acme App');
  assert.equal(projectFor(config, { label: 'fix-1249-audio-quality-backfill', repo: 'acme-app' }), 'Acme App');
  assert.equal(projectFor(config, { label: 'tools', repo: 'acme-tools' }), 'Acme Tools');
  assert.equal(projectFor(config, { label: 'dispatch view', repo: 'acme-dispatch' }), 'Acme Tools');
  assert.equal(projectFor(config, { label: 'office backend', repo: 'agent-office' }), null);
  assert.equal(projectFor(config, { label: 'assets' }), null);
  assert.equal(projectFor(config, undefined), null);
});

test('a bad config is refused whole, and the next one is tried', () => {
  assert.throws(() => parseConfig('{"floors": 3}'));
  assert.throws(() => parseConfig('{"floors": [{}]}'));
  const dir = mkdtempSync(path.join(tmpdir(), 'lin-'));
  writeFileSync(path.join(dir, 'linear-boards.json'), '{"floors": 3}');
  const warn = console.warn;
  console.warn = () => {};
  try {
    assert.ok(loadConfig(dir).floors.length > 0, 'falls back to the bundled one');
  } finally {
    console.warn = warn;
  }
  writeFileSync(path.join(dir, 'linear-boards.json'), '{"floors":[{"project":"X","labels":["x"]}]}');
  assert.deepEqual(loadConfig(dir).floors.map((f) => f.project), ['X']);
});

// A stand-in for Linear: answers each query with the issues it was asked for.
function fakeLinear(all: Record<string, LinearNode[]>, calls: string[] = []) {
  const raw = (x: LinearNode) => ({ ...x, state: { type: x.stateType } });
  return async (query: string, vars: Record<string, any>) => {
    const project = query.includes('ProjectBoard') ? (vars.name as string) : 'today';
    calls.push(project);
    const pool = all[project] ?? [];
    const pick = (f: any) => pool.filter((x) => (f.state.type.in ? f.state.type.in.includes(x.stateType) : f.state.type.eq === x.stateType) && (!f.completedAt || Date.parse(x.completedAt ?? '') > Date.parse(f.completedAt.gt)));
    return {
      organization: { urlKey: 'ws' },
      customViews: { nodes: [{ name: '今天', slugId: 'v1' }] },
      teams: { nodes: [{ key: 'JOS' }] },
      projects: { nodes: [{ slugId: 'p1' }] },
      todo: { nodes: pick(vars.todo).map(raw) },
      doing: { nodes: pick(vars.doing).map(raw) },
      done: { nodes: pick(vars.done).map(raw) },
    };
  };
}
const spaces = async () => new Map([['herdr-ws-w9d', { label: 'acme main', repo: 'acme-app' }], ['herdr-ws-w1s', { label: '素材整理' }]]);

test('floor one shows the 今天 issues; a project floor shows its project; others say there is none', async () => {
  const post = fakeLinear({
    today: [node('今天做白板', 'started'), node('今天写日报', 'unstarted'), node('昨天的', 'completed', { completedAt: iso(30) }), node('今天已完成', 'completed', { completedAt: new Date(startOfDay(NOW) + 60_000).toISOString() })],
    'Acme App': [node('修录音', 'started'), node('首发清单', 'unstarted', { priority: 1 }), node('上周做完', 'completed', { completedAt: iso(24 * 3) }), node('一个月前', 'completed', { completedAt: iso(24 * 30) })],
  });
  const boards = new LinearBoards({ dataDir: '/x', post, workspaces: spaces, config, now: () => NOW });
  await boards.refresh();

  const first = boards.board('herdr-all', '全部 agent');
  assert.equal(first.kind, 'today');
  assert.equal(first.url, 'https://linear.app/ws/view/v1');
  assert.deepEqual(first.columns.map((c) => c.cards.map((x) => x.title)), [['今天写日报'], ['今天做白板'], ['今天已完成']]);
  assert.equal(first.note, undefined);
  assert.equal(first.sample, undefined, 'a board read with a key is not a sample');

  const acme = boards.board('herdr-ws-w9d', 'acme main');
  assert.equal(acme.kind, 'project');
  assert.equal(acme.title, 'Acme App');
  assert.equal(acme.url, 'https://linear.app/ws/project/p1');
  assert.deepEqual(acme.columns.map((c) => c.cards.map((x) => x.title)), [['首发清单'], ['修录音'], ['上周做完']]);

  const none = boards.board('herdr-ws-w1s', '素材整理');
  assert.equal(none.kind, 'none');
  assert.deepEqual(none.columns.map((c) => c.cards.length), [0, 0, 0]);
  assert.match(none.note ?? '', /没有对应/);
});

test('an issue closed in Linear moves to done on the next read', async () => {
  const issue = node('做白板', 'started');
  const pool: Record<string, LinearNode[]> = { today: [issue] };
  const boards = new LinearBoards({ dataDir: '/x', post: (q, v) => fakeLinear(pool)(q, v), workspaces: spaces, config, now: () => NOW });
  await boards.refresh();
  assert.deepEqual(boards.board('herdr-all', '').columns.map((c) => c.cards.length), [0, 1, 0]);
  pool.today = [{ ...issue, stateType: 'completed', completedAt: new Date(NOW - 60_000).toISOString() }];
  await boards.refresh();
  assert.deepEqual(boards.board('herdr-all', '').columns.map((c) => c.cards.length), [0, 0, 1]);
});

test('with no 今天 label or issues, floor one says so instead of looking broken', async () => {
  const boards = new LinearBoards({ dataDir: '/x', post: fakeLinear({}), workspaces: spaces, config, now: () => NOW });
  assert.match(boards.board('herdr-all', '').note ?? '', /读取/);
  await boards.refresh();
  assert.match(boards.board('herdr-all', '').note ?? '', /今天/);
});

test('a failed read keeps the last cards and says how old they are', async () => {
  let ok = true;
  const good = fakeLinear({ today: [node('留着', 'started')] });
  let clock = NOW;
  const boards = new LinearBoards({ dataDir: '/x', post: async (q, v) => (ok ? good(q, v) : Promise.reject(new Error('Linear 500'))), workspaces: spaces, config, now: () => clock });
  await boards.refresh();
  ok = false;
  clock += 5 * 60_000;
  const warn = console.warn;
  console.warn = () => {};
  try {
    await boards.refresh();
  } finally {
    console.warn = warn;
  }
  const b = boards.board('herdr-all', '');
  assert.deepEqual(b.columns[1].cards.map((c) => c.title), ['留着']);
  assert.match(b.note ?? '', /5 分钟前/);
});

test('with no key the boards show sample cards and say so', async () => {
  const boards = new LinearBoards({ dataDir: '/x', post: null, workspaces: spaces, config, now: () => NOW });
  await boards.refresh();
  for (const [id, name] of [['herdr-all', ''], ['herdr-ws-w9d', 'acme main'], ['herdr-ws-w1s', '素材整理']]) {
    const b = boards.board(id, name);
    assert.equal(b.sample, true, `${id} says its cards are made up`);
    if (id === 'herdr-ws-w1s') continue;
    assert.match(b.note ?? '', /示例数据/);
    assert.ok(b.columns.every((c) => c.cards.length > 0), `${id} has cards in every column`);
  }
});

test('the queries sent to Linear only read', async () => {
  const sent: string[] = [];
  const post = async (q: string, v: Record<string, any>) => (sent.push(q), fakeLinear({})(q, v));
  await fetchToday(post, '今天', '今天', NOW);
  await fetchProject(post, 'Acme Tools', NOW);
  assert.equal(sent.length, 2);
  for (const q of sent) assert.ok(!/mutation/i.test(q), 'no mutation');
});

test('Linear ignores credentials until enabled, then prefers the environment, private file and keychain in order', async () => {
  const KEY = 'lin_api_' + 'a'.repeat(30) + 'WXYZ';
  const dir = mkdtempSync(path.join(tmpdir(), 'key-'));
  const file = path.join(dir, 'linear-api-key');
  const enabled = { AGENT_OFFICE_LINEAR: '1' };
  assert.equal(await findKey({ env: { LINEAR_API_KEY: KEY }, file, platform: 'linux' }), undefined, 'ignore inherited credentials without opt-in');
  assert.equal(await findKey({ env: {}, file, platform: 'darwin', keychain: async () => KEY }), undefined, 'ignore the login keychain by default');
  const none = async () => undefined;
  assert.deepEqual(await findKey({ env: { ...enabled, LINEAR_API_KEY: KEY }, file, platform: 'darwin', keychain: none }), { key: KEY, from: 'LINEAR_API_KEY' });
  assert.equal(await findKey({ env: enabled, file, platform: 'linux' }), undefined);
  writeFileSync(file, KEY + '\n');
  chmodSync(file, 0o644);
  const warn = console.warn;
  console.warn = () => {};
  try {
    assert.equal(await findKey({ env: enabled, file, platform: 'linux' }), undefined, 'a file others can read is refused');
  } finally {
    console.warn = warn;
  }
  chmodSync(file, 0o600);
  assert.equal(await findKey({ env: {}, file, platform: 'linux' }), undefined, 'ignore the private key file by default');
  assert.deepEqual(await findKey({ env: enabled, file, platform: 'linux' }), { key: KEY, from: file });
  const viaKeychain = await findKey({ env: enabled, file: path.join(dir, 'nope'), platform: 'darwin', keychain: async (s) => (s === 'linear-api-key' ? KEY + '\n' : undefined) });
  assert.equal(viaKeychain?.key, KEY);
  assert.equal(tail4(KEY), '…WXYZ');
  assert.ok(!tail4(KEY).includes('lin_api'));
  assert.equal(await findKey({ env: { ...enabled, LINEAR_API_KEY: 'short' }, file: path.join(dir, 'nope'), platform: 'linux' }), undefined);
});
