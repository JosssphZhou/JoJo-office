// The dispatcher machine's data (server/herdr/dispatcher.ts): every task the dispatch book registers
// spins it once, a task the events log also names spins it once, and a handed-back or merged task pays
// out. Run through the real server and a real WebSocket, with the book, the log and the handoff folders
// as files in a throwaway home.
import test from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import { loadConfig } from '../src/server/config.js';
import { startServer } from '../src/server/server.js';
import type { ServerMsg } from '../src/shared/protocol.js';

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address() as net.AddressInfo;
      s.close(() => resolve(port));
    });
  });

interface Fixture {
  office: Awaited<ReturnType<typeof startServer>>;
  inbox: ServerMsg[];
  /** Registers a task (a handoff folder with its task file, and a book entry for its pane) and reads the book. */
  register(name: string, label: string, extra?: Record<string, unknown>): Promise<void>;
  handoff(label: string, first: string): void;
  events: string;
  settle(): Promise<void>;
  home: string;
}

async function fixture(t: { after(fn: () => void): void }, opts: { book?: boolean; events?: boolean; old?: string[] } = {}): Promise<Fixture> {
  const home = mkdtempSync(path.join(os.tmpdir(), 'dispatcher-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const root = path.join(home, 'handoffs');
  const book = opts.book === false ? '' : path.join(home, 'watch.json');
  const events = opts.events === false ? '' : path.join(home, 'events.jsonl');
  const entries: Record<string, unknown> = {};
  const agents: Record<string, unknown>[] = [];
  const cfg = loadConfig(['--home', home, '--password', 'fixture', '--port', String(await freePort())]);
  cfg.source = 'herdr';
  const add = (name: string, label: string, extra: Record<string, unknown> = {}) => {
    const dir = path.join(root, label);
    mkdirSync(dir, { recursive: true });
    const taskfile = path.join(dir, '任务书.md');
    writeFileSync(taskfile, `# ${label}\n状态：进行中\n`);
    const pane = `w:${name}`;
    agents.push({ name, pane_id: pane, workspace_id: 'w', agent: 'claude', agent_status: 'working', cwd: home, agent_session: { value: `s-${name}`, model: 'claude-sonnet-5-5' } });
    entries[name] = { name, pane_id: pane, label, kind: '开发', taskfile, agent: 'claude', session_id: `s-${name}`, cwd: home, registered_at: '2026-10-03T00:30:06+08:00', ...extra };
    if (book) writeFileSync(book, JSON.stringify(entries));
  };
  if (book) writeFileSync(book, '{}');
  if (events) writeFileSync(events, '');
  for (const label of opts.old ?? []) add(`old-${label}`, label);
  const office = await startServer(cfg, {
    publicDir: (mkdirSync(path.join(home, 'public')), path.join(home, 'public')),
    herdr: {
      pollMs: 100_000,
      namer: null,
      eventsFile: events,
      details: { book, events, roots: [root], session: async (a) => ({ model: (a.agent_session as { model?: string } | undefined)?.model }) },
      run: async (args) => (args[0] === 'agent' ? JSON.stringify({ result: { agents } }) : args[0] === 'workspace' ? JSON.stringify({ result: { workspaces: [{ workspace_id: 'w', label: 'Test' }] } }) : ''),
      act: async () => {
        throw new Error('read-only test');
      },
    },
  });
  t.after(() => void office.shutdown());
  const base = `http://127.0.0.1:${cfg.port}`;
  const ws = new WebSocket(base.replace('http', 'ws') + '/ws', { origin: base });
  t.after(() => ws.terminate());
  const inbox: ServerMsg[] = [];
  ws.on('message', (raw) => inbox.push(JSON.parse(raw.toString())));
  await new Promise<void>((resolve, reject) => {
    ws.once('open', resolve);
    ws.once('error', reject);
  });
  let pings = 0;
  const settle = async () => {
    const at = ++pings + 500;
    ws.send(JSON.stringify({ t: 'ping', at }));
    for (let i = 0; i < 300 && !inbox.some((m) => m.t === 'pong' && (m as { at?: number }).at === at); i++) await new Promise((r) => setTimeout(r, 10));
  };
  await settle();
  inbox.length = 0;
  return {
    office,
    inbox,
    events,
    home,
    settle,
    async register(name, label, extra = {}) {
      add(name, label, extra);
      await office.herdr.refresh();
      await settle();
    },
    handoff(label, first) {
      writeFileSync(path.join(root, label, '交回.md'), `${first}\n正文\n`);
    },
  };
}

const spins = (inbox: ServerMsg[]) => inbox.filter((m): m is Extract<ServerMsg, { t: 'task.dispatch' }> => m.t === 'task.dispatch');
const stages = (inbox: ServerMsg[]) => inbox.filter((m): m is Extract<ServerMsg, { t: 'task.stage' }> => m.t === 'task.stage');

test('a task the dispatch book gains spins the machine once, with model, project and task name; the book it started with does not', async (t) => {
  const f = await fixture(t, { old: ['旧任务'] });
  await f.office.herdr.refresh();
  await f.settle();
  assert.deepEqual(spins(f.inbox), [], 'a book entry that was there before the office started is history');
  await f.register('first', '新任务');
  await f.office.herdr.refresh();
  await f.office.herdr.refresh();
  await f.settle();
  const [spin] = spins(f.inbox);
  assert.equal(spins(f.inbox).length, 1, 'registered after start-up: one spin, and polling again does not respin it');
  assert.equal(spin.target, 'first');
  assert.equal(spin.task, '新任务');
  assert.equal(spin.model, 'claude-sonnet-5-5', 'the model the pane runs on, from its session');
  assert.ok(spin.project, "the project is the pane's floor");
  await f.register('second', '第二个任务');
  assert.deepEqual(
    spins(f.inbox).map((s) => s.task),
    ['新任务', '第二个任务'],
  );
});

test('a task named by both the events log and the book spins once', async (t) => {
  const f = await fixture(t);
  appendFileSync(f.events, JSON.stringify({ type: 'dispatch', target: 'twice', run_id: 'run-1', task: '日志里的说法', actual: { model: 'gpt-6-astra', executor: 'codex-cli' }, ts: Date.now() }) + '\n');
  await f.register('twice', '同一个任务', { run_id: 'run-1' });
  await f.office.herdr.refresh();
  await f.settle();
  assert.equal(spins(f.inbox).length, 1);
  // a second, different task still spins
  await f.register('other', '另一个任务');
  await f.office.herdr.refresh();
  await f.settle();
  assert.equal(spins(f.inbox).length, 2);
});

test('the events log alone still spins the machine, as it did before the book', async (t) => {
  const f = await fixture(t, { book: false });
  appendFileSync(f.events, JSON.stringify({ type: 'dispatch', target: 'code-review', task: '审查', actual: { model: 'gpt-6.1-sol', executor: 'codex-cli' }, ts: Date.now() }) + '\n');
  await f.office.herdr.refresh();
  await f.settle();
  assert.deepEqual(
    spins(f.inbox).map((s) => [s.target, s.model]),
    [['code-review', 'gpt-6.1-sol']],
  );
});

test('a handoff that says 已交回 pays the machine out once, and 已合并 pays the jackpot once', async (t) => {
  const f = await fixture(t);
  await f.register('worker', '要交回的任务');
  await f.office.herdr.refresh();
  assert.deepEqual(stages(f.inbox), [], 'still being worked on: no payout');
  f.handoff('要交回的任务', '状态：已交回');
  await f.office.herdr.refresh();
  await f.office.herdr.refresh();
  await f.settle();
  assert.deepEqual(
    stages(f.inbox).map((s) => [s.task, s.stage]),
    [['要交回的任务', 'returned']],
  );
  f.handoff('要交回的任务', '状态：已合并');
  await f.office.herdr.refresh();
  await f.office.herdr.refresh();
  await f.settle();
  assert.deepEqual(
    stages(f.inbox).map((s) => s.stage),
    ['returned', 'merged'],
  );
});

test('with no log and no book the machine says it is not connected and never spins', async (t) => {
  const f = await fixture(t, { book: false, events: false });
  await f.office.herdr.refresh();
  await f.settle();
  assert.deepEqual(spins(f.inbox), []);
  const states = f.inbox.filter((m) => m.t === 'dispatcher.state');
  assert.ok(states.length >= 1);
  assert.ok(states.every((m) => (m as { connected: boolean }).connected === false));
});

test('with a book the machine says it is connected', async (t) => {
  const f = await fixture(t);
  await f.office.herdr.refresh();
  await f.settle();
  const states = f.inbox.filter((m) => m.t === 'dispatcher.state');
  assert.ok(states.length >= 1);
  assert.equal((states[states.length - 1] as { connected: boolean }).connected, true);
});
