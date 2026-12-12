import { signedCookie } from './support/visitor-auth.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync, renameSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../src/server/config.js';
import { startServer } from '../src/server/server.js';

test('staff shows current session separately from dispatch and reads only its registered handoff', async t => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'staff-details-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const root = path.join(home, 'handoffs');
  const dir = path.join(root, 'task'); mkdirSync(dir, { recursive: true });
  const taskfile = path.join(dir, '任务书.md');
  writeFileSync(taskfile, '# Example\n状态：进行中\n');
  const book = path.join(home, 'watch.json'), events = path.join(home, 'events.jsonl');
  const rec = { name: 'employee', pane_id: 'w:p', session_id: 's1', taskfile, agent: 'codex-cli', run_id: 'run1' };
  writeFileSync(book, JSON.stringify({ employee: rec }));
  writeFileSync(events, JSON.stringify({ type: 'dispatch', target: 'employee', run_id: 'run1', actual: { model: 'gpt-6-astra', effort: 'high', executor: 'codex-cli' } }));
  const agent = { name: 'employee', pane_id: 'w:p', workspace_id: 'w', agent: 'codex', agent_status: 'done', agent_session: { value: 's1', model: 'gpt-6-sol', effort: 'medium' } };
  const cfg = loadConfig(['--home', home, '--password', 'fixture', '--port', '4702']); cfg.source = 'herdr';
  // The observer answers only a request whose Host names the port it listens on.
  cfg.port = await new Promise<number>(resolve => { const probe = net.createServer().listen(0, '127.0.0.1', () => { const { port } = probe.address() as net.AddressInfo; probe.close(() => resolve(port)); }); });
  const publicDir = path.join(home, 'public'); mkdirSync(publicDir);
  const office = await startServer(cfg, { publicDir, herdr: { pollMs: 100_000, namer: null, eventsFile: events,
    details: { book, events, roots: [root], session: async a => ({ model: (a.agent_session as any)?.model, effort: (a.agent_session as any)?.effort }) },
    run: async args => args[0] === 'agent' ? JSON.stringify({ result: { agents: [agent] } }) : args[0] === 'workspace' ? JSON.stringify({ result: { workspaces: [{ workspace_id: 'w', label: 'Test' }] } }) : '',
    act: async () => { throw new Error('Read-only test'); },
  } });
  t.after(() => office.shutdown());
  // Each project is a floor; this employee has no folder, so it is on the one for everything else.
  const floor = office.floors().find(f => office.herdr.workers(f).length)!;
  const staff = () => office.herdr.workers(floor)[0].staff!;
  assert.equal(staff()?.actualModel, 'gpt-6-sol');
  assert.equal(staff().requestedModel, 'gpt-6-astra');
  assert.equal(staff().stage, 'working', 'done terminal status does not mean delivered');
  assert.equal(staff().executor, 'codex-cli');
  agent.agent_session.model = 'gpt-6-astra'; await office.herdr.refresh();
  assert.equal(staff().actualModel, 'gpt-6-astra');
  writeFileSync(path.join(dir, '交回.md'), '状态：已交回\nResult\n'); await office.herdr.refresh();
  assert.equal(staff().stage, 'returned');
  const id = office.herdr.workers(floor)[0].id;
  const token = staff().task!.token;
  assert.equal((await office.herdr.document(id, token, 'handoff')).text, '状态：已交回\nResult\n');
  const { port } = cfg;
  const cookie = await signedCookie(`http://127.0.0.1:${port}`, office);
  const over = async (t: string, k = 'handoff') => { const r = await fetch(`http://127.0.0.1:${port}/staff/doc?${new URLSearchParams({ w: id, t, k })}`, { headers: { cookie } }); return { status: r.status, body: await r.json() as Record<string, unknown> }; };
  assert.deepEqual(await over(token), { status: 200, body: { text: '状态：已交回\nResult\n' } }, 'the page reads a task file through the office');
  assert.equal((await over('not-the-token')).status, 409);
  assert.equal((await over(token, '../../secret')).status, 409, 'only the two named files, never a path');
  writeFileSync(path.join(dir, '交回.md'), '状态：已合并\n'); await office.herdr.refresh();
  assert.equal(staff().stage, 'merged');
  rmSync(path.join(dir, '交回.md'));
  assert.equal((await office.herdr.document(id, token, 'handoff')).error, 'missing');
  symlinkSync(taskfile, path.join(dir, '交回.md'));
  assert.equal((await office.herdr.document(id, token, 'handoff')).error, 'unavailable');
  assert.equal((await over(token)).status, 403);
  renameSync(dir, path.join(root, 'renamed'));
  assert.equal((await office.herdr.document(id, token, 'task')).error, 'missing');
  rec.taskfile = path.join(root, 'renamed', '任务书.md'); writeFileSync(book, JSON.stringify({ employee: rec })); await office.herdr.refresh();
  assert.equal(staff().task?.name, 'renamed');
  assert.equal((await office.herdr.document(id, token, 'task')).error, 'stale');
  rec.taskfile = path.join(home, 'secret.md'); writeFileSync(rec.taskfile, 'secret'); writeFileSync(book, JSON.stringify({ employee: rec })); await office.herdr.refresh();
  assert.equal(staff().task, undefined, 'outside registered handoff root is refused');
  agent.agent_session = { value: 's2' } as typeof agent.agent_session; await office.herdr.refresh();
  assert.equal(staff(), undefined, 'a new session in the same pane carries nothing of the old one');
});
