import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../src/server/config.js';
import { startServer } from '../src/server/server.js';
import { NO_FEATURES } from '../src/shared/features.js';
import type { RoomDocReply, RoomReply, RoomState } from '../src/shared/meeting-room.js';

// From the real entry: an office watching herdr (its `herdr` commands answered by the test), asked over HTTP as the page asks.

test('the herdr office answers what is in the meeting room and opens a review’s files, read-only', async (t) => {
  const home = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'meeting-http-')));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const root = path.join(home, 'handoffs');
  const dir = path.join(root, '眼睛跟随');
  mkdirSync(dir, { recursive: true });
  const at = (Date.now() - 10 * 60_000) / 1000;
  const write = (name: string, text: string) => {
    writeFileSync(path.join(dir, name), text);
    utimesSync(path.join(dir, name), at, at);
  };
  write('任务书.md', '# 眼睛跟随\n');
  write('审查任务书.md', '# 审查任务书：眼睛跟随（固件加网关）\n');
  write('交回.md', '状态：已交回\n');
  writeFileSync(path.join(home, 'secret.md'), 'secret');
  const book = path.join(home, 'watch.json');
  const inbox = path.join(home, 'inbox.jsonl');
  writeFileSync(book, JSON.stringify({ 'eyes-review-codex': { name: 'eyes-review-codex', pane_id: 'w:p2', session_id: 's2', taskfile: path.join(dir, '审查任务书.md'), notify_target: 'w0:p1' } }));
  writeFileSync(inbox, JSON.stringify({ name: 'eyes-dev-codex', kind: 'done', pane_id: 'w:p1', taskfile: path.join(dir, '任务书.md'), notify_target: 'w0:p1' }) + '\n');
  const agents = [
    { name: 'eyes-dev-codex', pane_id: 'w:p1', workspace_id: 'w', agent: 'codex', agent_status: 'done', agent_session: { value: 's1' } },
    { name: 'eyes-review-codex', pane_id: 'w:p2', workspace_id: 'w', agent: 'codex', agent_status: 'working', agent_session: { value: 's2' } },
  ];
  const cfg = loadConfig(['--home', home, '--password', 'fixture', '--port', '4716']);
  cfg.source = 'herdr';
  // The observer answers only a request whose Host names the port it listens on.
  cfg.port = await new Promise<number>((resolve) => {
    const probe = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as net.AddressInfo;
      probe.close(() => resolve(port));
    });
  });
  const publicDir = path.join(home, 'public');
  mkdirSync(publicDir);
  const sent: string[][] = [];
  // The room's clock, so the test can have the folders looked through again without waiting.
  let now = Date.now();
  const office = await startServer(cfg, {
    publicDir,
    features: { ...NO_FEATURES, meetingRoom: true },
    herdr: {
      pollMs: 100_000,
      namer: null,
      eventsFile: path.join(home, 'events.jsonl'),
      details: { book: '', events: '', roots: [], session: async () => undefined },
      room: { book, inbox, roots: [root], now: () => now },
      run: async (args) => (args[0] === 'agent' ? JSON.stringify({ result: { agents } }) : args[0] === 'workspace' ? JSON.stringify({ result: { workspaces: [{ workspace_id: 'w', label: 'Test' }] } }) : ''),
      act: async (args) => {
        sent.push(args);
        throw new Error('The meeting room sends nothing to a pane');
      },
    },
  });
  t.after(() => office.shutdown());
  const get = async <T>(url: string): Promise<{ status: number; body: T }> => {
    const r = await fetch(`http://127.0.0.1:${cfg.port}${url}`);
    return { status: r.status, body: (await r.json()) as T };
  };

  const first = await get<RoomState>('/meetings/room');
  assert.equal(first.status, 200);
  assert.ok(first.body.on);
  const room = first.body;
  assert.equal(room.meetings.length, 1);
  const m = room.meetings[0];
  const floor = office.floors().find((f) => office.herdr.workers(f).length)!.id;
  assert.deepEqual([m.title, m.task, m.phase, m.live, m.floor], ['眼睛跟随（固件加网关）', '眼睛跟随', 'reviewing', true, floor]);
  assert.deepEqual(room.tables, { [floor]: m.id });
  const workers = office.herdr.workers(office.floors().find((f) => f.id === floor));
  assert.deepEqual(
    m.seats.map((s) => [s.role, s.workerId, s.chair, s.status]),
    [
      ['review', workers.find((w) => w.name === 'eyes-review-codex')!.id, 'review-1', 'working'],
      ['dev', workers.find((w) => w.name === 'eyes-dev-codex')!.id, undefined, 'done'],
    ],
    'the seats name the office’s own employees, so the page can walk the reviewer to the review desk',
  );
  assert.deepEqual(m.files.map((f) => [f.kind, f.name]), [['task', '任务书.md'], ['brief', '审查任务书.md'], ['handoff', '交回.md']]);
  assert.deepEqual((await get<RoomReply>(`/meetings/room?v=${room.v}`)).body, { same: true });

  const token = (name: string) => m.files.find((f) => f.name === name)!.token;
  const doc = (tok: string) => get<RoomDocReply>(`/meetings/doc?${new URLSearchParams({ t: tok })}`);
  assert.deepEqual(await doc(token('审查任务书.md')), { status: 200, body: { text: '# 审查任务书：眼睛跟随（固件加网关）\n', name: '审查任务书.md' } });
  assert.equal((await doc('not-a-token')).status, 409);
  assert.equal((await doc('../secret.md')).status, 409, 'a file is named by its token, never by a path');
  assert.equal((await doc(path.join(home, 'secret.md'))).status, 409);
  rmSync(path.join(dir, '交回.md'));
  assert.equal((await doc(token('交回.md'))).status, 404);
  symlinkSync(path.join(home, 'secret.md'), path.join(dir, '交回.md'));
  assert.deepEqual(await doc(token('交回.md')), { status: 403, body: { error: 'unavailable' } }, 'a link out of the task folder is not followed');
  // The verdict comes in while the page is watching: the next time the folders are looked through, the page is told.
  writeFileSync(path.join(dir, '审查结论.md'), '有挡路问题 2 个\n\n## Spec（任务要求）\n\n1. **挡路｜固件**：停止追踪后时间戳仍保留。\n2. **挡路｜网关**：新增了可写接口。\n');
  // The room's clock goes on past the moment the verdict was written (a file from after its `now` isn't
  // there yet), however long the test took to get here, and far enough for the folders to be looked through again.
  now = Date.now() + 6000;
  await office.herdr.refresh();
  const next = (await get<RoomReply>(`/meetings/room?v=${room.v}`)).body;
  assert.ok('on' in next && next.on, 'a new verdict is a new version');
  assert.deepEqual([next.meetings[0].phase, next.meetings[0].live, next.meetings[0].rounds[0].verdict, next.meetings[0].rounds[0].issues], ['failed', true, 'fail', ['停止追踪后时间戳仍保留', '新增了可写接口']]);
  assert.deepEqual(sent, [], 'reading the room sends nothing to herdr');
});
