import { signedCookie } from './support/visitor-auth.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import WebSocket from 'ws';
import { loadConfig } from '../src/server/config.js';
import { startServer } from '../src/server/server.js';
import type { HerdrAgent } from '../src/server/herdr/mapping.js';

const freePort = () => new Promise<number>((resolve) => {
  const s = net.createServer();
  s.listen(0, '127.0.0.1', () => {
    const port = (s.address() as net.AddressInfo).port;
    s.close(() => resolve(port));
  });
});

test('the staff card jumps to a pane, answers a worker that is waiting, and the worker\'s hand goes down', async (t) => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'office-desk-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const cfg = loadConfig(['--home', home, '--password', 'fixture', '--port', String(await freePort())]);
  cfg.source = 'herdr';
  const agents: (HerdrAgent & { name: string })[] = [
    { pane_id: 'w1:p1', workspace_id: 'w1', name: 'asker', agent: 'claude', agent_status: 'blocked', terminal_title_stripped: '整理录音命名' },
    { pane_id: 'w1:p2', workspace_id: 'w1', name: 'busy', agent: 'codex', agent_status: 'working', terminal_title_stripped: '读取并执行任务书', display_agent: '修复登录跳转' },
    { pane_id: 'w2:p1', workspace_id: 'w2', name: 'elsewhere', agent: 'pi', agent_status: 'blocked' },
  ];
  const acts: string[][] = [];
  let askerStatus = 'blocked';
  let askerSeq = 7;
  const office = await startServer(cfg, { herdr: {
    pollMs: 100_000,
    eventsFile: path.join(home, 'events.jsonl'),
    sleep: async () => {},
    namer: null,
    run: async (args) => {
      if (args[0] === 'agent' && args[1] === 'list') return JSON.stringify({ result: { agents: agents.map((a) => (a.pane_id === 'w1:p1' ? { ...a, agent_status: 'blocked' } : a)) } });
      if (args[0] === 'agent' && args[1] === 'get') return JSON.stringify({ result: { agent: { agent_status: askerStatus, state_change_seq: askerSeq } } });
      if (args[0] === 'workspace') return JSON.stringify({ result: { workspaces: [{ workspace_id: 'w1', label: '一号工作区' }, { workspace_id: 'w2', label: '二号工作区' }] } });
      if (args[0] === 'pane' && args[1] === 'read') return '无关的行\n\n你想用哪个方案？\n  1. A\n  2. B\n';
      return '';
    },
    act: async (args) => {
      acts.push(args);
      // The asker takes the Return: it starts working.
      if (args[1] === 'send-keys') { askerStatus = 'working'; askerSeq++; }
      return { ok: true, out: '' };
    },
  } });
  t.after(() => office.shutdown());
  const all = office.floors().find((f) => f.id === 'herdr-other')!;
  const workers = () => office.herdr.workers(all);
  const asker = workers().find((w) => w.name === 'asker')!;
  const busy = workers().find((w) => w.name === 'busy')!;
  const elsewhere = workers().find((w) => w.name === 'elsewhere')!;
  assert.equal(busy.topic, '修复登录跳转', 'the name a dispatcher gave the task with goes over his head');
  assert.equal(asker.topic, '整理录音命名', 'else a Chinese pane title');
  assert.equal(elsewhere.topic, undefined);
  assert.equal(asker.name, 'asker', 'the herdr name is kept for the card');

  const base = `http://127.0.0.1:${cfg.port}`;
  const ws = new WebSocket(base.replace('http', 'ws') + '/ws', { origin: base, headers: { cookie: await signedCookie(base, office) } });
  t.after(() => ws.terminate());
  const inbox: any[] = [];
  ws.on('message', (raw) => inbox.push(JSON.parse(raw.toString())));
  await new Promise<void>((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject); });
  const until = async (fn: () => boolean) => {
    const deadline = Date.now() + 3000;
    while (!fn() && Date.now() < deadline) await new Promise((r) => setTimeout(r, 10));
    assert.ok(fn(), 'expected WebSocket response');
  };
  const send = (m: object) => ws.send(JSON.stringify(m));
  await until(() => inbox.some((m) => m.t === 'welcome'));
  send({ t: 'floor.go', floor: 'herdr-other' });
  await until(() => inbox.some(m => m.t === 'floor.enter' && m.floor === 'herdr-other'));

  // The card: his herdr name, his floor and the last lines of his pane.
  send({ t: 'desk.card', workerId: asker.id });
  await until(() => inbox.some((m) => m.t === 'desk.card'));
  assert.deepEqual(inbox.find((m) => m.t === 'desk.card'), { t: 'desk.card', workerId: asker.id, origName: 'asker', workspace: '一号工作区', lines: ['无关的行', '你想用哪个方案？', '  1. A', '  2. B'] });

  // Jump: the one herdr command that brings his pane to the front.
  send({ t: 'desk.jump', workerId: busy.id });
  await until(() => inbox.some((m) => m.t === 'desk.result' && m.what === 'jump'));
  assert.deepEqual(acts, [['agent', 'focus', 'w1:p2']]);
  assert.equal(inbox.find((m) => m.t === 'desk.result' && m.what === 'jump').ok, true);
  acts.length = 0;

  // A worker that isn't waiting is not typed to; a worker from another floor, or one that isn't there, is not either.
  send({ t: 'desk.reply', workerId: busy.id, text: '不该发出去' });
  await until(() => inbox.some((m) => m.t === 'desk.result' && m.what === 'reply' && m.workerId === busy.id));
  assert.equal(inbox.find((m) => m.t === 'desk.result' && m.workerId === busy.id && m.what === 'reply').ok, false);
  send({ t: 'desk.reply', workerId: 'h-nobody', text: '不该发出去' });
  send({ t: 'desk.jump', workerId: 'h-nobody' });
  send({ t: 'desk.reply', workerId: asker.id, text: '   ' });
  await until(() => inbox.some((m) => m.t === 'desk.result' && m.what === 'reply' && m.workerId === asker.id));
  assert.deepEqual(acts, [], 'nothing reached a pane');
  assert.equal(inbox.find((m) => m.t === 'desk.result' && m.workerId === asker.id).ok, false);
  inbox.length = 0;

  // The reply: typed, Return pressed, said over his head, and his hand is down at once.
  assert.equal(workers().find((w) => w.id === asker.id)!.status, 'needs_input');
  send({ t: 'desk.reply', workerId: asker.id, text: '选 2，只改有冲突的' });
  await until(() => inbox.some((m) => m.t === 'desk.result' && m.what === 'reply'));
  assert.deepEqual(acts, [['pane', 'send-text', 'w1:p1', '选 2，只改有冲突的'], ['pane', 'send-keys', 'w1:p1', 'Enter']]);
  assert.deepEqual(inbox.find((m) => m.t === 'desk.said'), { t: 'desk.said', workerId: asker.id, text: '选 2，只改有冲突的' });
  assert.equal(inbox.find((m) => m.t === 'desk.result').ok, true);
  assert.equal(workers().find((w) => w.id === asker.id)!.status, 'working');
  // herdr still says blocked on the next poll, but the hand stays down for a few seconds.
  await office.herdr.refresh();
  assert.equal(workers().find((w) => w.id === asker.id)!.status, 'working');
  assert.equal(workers().find((w) => w.id === elsewhere.id)!.status, 'needs_input', 'the others are not touched');
});
