import { signedCookie } from './support/visitor-auth.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync, appendFileSync, renameSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import http from 'node:http';
import WebSocket from 'ws';
import { loadConfig } from '../src/server/config.js';
import { startServer } from '../src/server/server.js';
import { sourceConfig } from '../src/server/herdr/mode.js';
import { DispatchTail } from '../src/server/herdr/dispatches.js';
import { observerVerdict } from '../src/shared/observer.js';
import type { HerdrAgent } from '../src/server/herdr/mapping.js';

const freePort = () => new Promise<number>(resolve => {
  const s = net.createServer(); s.listen(0, '127.0.0.1', () => {
    const port = (s.address() as net.AddressInfo).port; s.close(() => resolve(port));
  });
});

test('real server maps herdr JSON, preserves panes on failure, and refuses every execution entrance', async t => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'office-herdr-regression-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const cfg = loadConfig(['--home', home, '--password', 'fixture', '--port', String(await freePort())]);
  cfg.source = 'herdr';
  const prior = path.join(cfg.dataDir, 'herdr/herdr-all/.agent-office');
  mkdirSync(prior, { recursive: true });
  writeFileSync(path.join(prior, 'queue.json'), JSON.stringify({ maxWorkers: 1, tasks: [{ id: 'saved', title: 'Saved task', prompt: 'Do not launch this saved task', status: 'queued', createdBy: 'fixture', createdAt: 1 }] }));
  let agents: HerdrAgent[] = [
    { pane_id: 'w1:p1', workspace_id: 'w1', agent: 'claude', agent_status: 'working', terminal_title_stripped: '测试任务' },
    { pane_id: 'w1:p2', workspace_id: 'w1', name: 'same', agent: 'codex', agent_status: 'blocked' },
    { pane_id: 'w2:p1', workspace_id: 'w2', name: 'same', agent: 'pi', agent_status: 'idle' },
  ];
  let malformed = false;
  const calls: string[][] = [];
  const office = await startServer(cfg, { herdr: { pollMs: 100_000, eventsFile: path.join(home, 'events.jsonl'), run: async args => {
    calls.push(args);
    if (args[0] === 'agent') return malformed ? '{"error":"unavailable"}' : JSON.stringify({ result: { agents } });
    if (args[0] === 'workspace') return JSON.stringify({ result: { workspaces: [{ workspace_id: 'w1', label: '工作区一' }, { workspace_id: 'w2', label: '工作区二' }, { workspace_id: 'w3', label: '空工作区' }] } });
    return '真实入口测试的模拟终端\nsecond line';
  } } });
  t.after(() => office.shutdown());
  const all = office.floors().find(f => f.id === 'herdr-all')!;
  all.queue.pump();
  assert.equal(all.workers.list().length, 0, 'persisted native queues must stay stopped');
  await Promise.all(office.floors().map(f => f.ready));
  assert.ok(office.floors().every(f => !existsSync(path.join(f.dir, '.agent-office/pty-host.json'))), 'observer floors never start a PTY host');
  // The unnamed pane sits on 其他 with the named ones outside any repository: the lobby seats nobody.
  assert.deepEqual(office.floors().map(f => [f.id, office.herdr.counts(f).workers]), [
    ['herdr-all', 0], ['herdr-other', 3],
  ]);
  const workers = () => office.floors().flatMap(f => office.herdr.workers(f));
  assert.equal(workers().length, 3);
  assert.equal(new Set(workers().map(w => w.id)).size, 3, 'duplicate names must retain both panes');
  assert.deepEqual(workers().map(w => [w.name, w.provider, w.status]), [['主对话', 'claude', 'working'], ['same', 'codex', 'needs_input'], ['same', 'pi', 'idle']]);
  assert.equal(office.floors().length, 2, 'empty workspaces never create floors');
  const first = workers()[0].id;
  agents[0].agent_status = 'done';
  await office.herdr.refresh();
  assert.equal(workers()[0].status, 'done'); assert.equal(workers()[0].acked, false);
  // The same worker, still at the table: a finished one moves to the end of it (herdr/seating.ts).
  assert.equal(workers()[0].id, first);
  assert.match(workers()[0].deskId, /^table-/);
  malformed = true; await office.herdr.refresh(); assert.equal(workers().length, 3);
  malformed = false; agents = agents.slice(0, 1); agents[0].workspace_id = 'w2';
  await office.herdr.refresh();
  assert.equal(workers().length, 1); assert.equal(workers()[0].id, first);
  assert.deepEqual(office.floors().map(f => f.id), ['herdr-all', 'herdr-other'], 'the unnamed pane keeps 其他 open');
  const base = `http://127.0.0.1:${cfg.port}`;
  assert.equal((await fetch(base)).status, 200, 'no password or cookie needed');
  assert.equal((await fetch(base + '/api/whoami')).status, 200);
  for (const endpoint of ['/api/term-drop', '/api/github']) {
    assert.equal((await fetch(base + endpoint, { method: 'POST', body: '{}' })).status, 403);
  }
  assert.equal((await fetch(base, { headers: { origin: 'https://foreign.example' } })).status, 403);
  assert.equal(await new Promise<number | undefined>((resolve, reject) => { const req = http.get(base, { headers: { host: `foreign.example:${cfg.port}` } }, res => { res.resume(); resolve(res.statusCode); }); req.on('error', reject); }), 403);
  assert.equal((await fetch(`http://127.0.0.1:${office.hookPort}/office/workers`, { method: 'POST', body: '{}' })).status, 403);
  const ws = new WebSocket(base.replace('http', 'ws') + '/ws', { origin: base, headers: { cookie: await signedCookie(base, office) } });
  t.after(() => ws.terminate());
  const inbox: any[] = [];
  ws.on('message', raw => inbox.push(JSON.parse(raw.toString())));
  await new Promise<void>((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject); });
  const until = async (fn: () => boolean) => {
    const deadline = Date.now() + 3000;
    while (!fn() && Date.now() < deadline) await new Promise(r => setTimeout(r, 10));
    assert.ok(fn(), 'expected WebSocket response');
  };
  await until(() => inbox.some(m => m.t === 'welcome'));
  assert.equal(inbox.find(m => m.t === 'welcome').floor, 'herdr-all');
  assert.deepEqual(inbox.find(m => m.t === 'welcome').floors.map((f: any) => [f.id, f.workers]), [
    ['herdr-all', 0], ['herdr-other', 1],
  ], 'the elevator receives updated counts after a pane moves and others disappear');
  // A laptop's screen opens on the floor its employee sits on: 其他, for the pane with no agent name.
  ws.send(JSON.stringify({ t: 'floor.go', floor: 'herdr-other' }));
  await until(() => inbox.some(m => m.t === 'floor.enter' && m.floor === 'herdr-other'));
  ws.send(JSON.stringify({ t: 'worker.attach', workerId: first }));
  await until(() => inbox.some(m => m.t === 'term.snapshot'));
  assert.match(inbox.find(m => m.t === 'term.snapshot').data, /模拟终端/);
  for (const m of [{ t: 'worker.spawn', deskId: 'desk-1' }, { t: 'term.input', workerId: first, data: 'touch should-never-run\r' }, { t: 'queue.add', prompt: 'no' }, { t: 'station.prompt', deskId: 'station-issues', prompt: 'no' }]) ws.send(JSON.stringify(m));
  // Four refused messages in a row bring one notice, not four: the page would stack them over the screen.
  ws.send(JSON.stringify({ t: 'ping', at: 1 }));
  await until(() => inbox.some(m => m.t === 'pong' && m.at === 1));
  assert.equal(inbox.filter(m => m.t === 'toast').length, 1);
  assert.match(inbox.find(m => m.t === 'toast').text, /view-only/);
  // Regression: combining expanded floors with the overview must never occupy the slot machine's front seat.
  agents = Array.from({ length: 35 }, (_, i) => ({ pane_id: `w1:p${i}`, workspace_id: 'w1', name: `crowd-${i}`, agent_status: 'idle' }));
  await office.herdr.refresh();
  const occupied = workers().map(w => w.deskId).filter(Boolean);
  assert.equal(workers().length, 35, 'overflow agents remain in the roster');
  assert.equal(occupied.length, 35);
  assert.equal(new Set(occupied).size, occupied.length, 'overflow cannot overlap existing workers');
  assert.ok(!occupied.includes('beanbag-12'), 'slot machine entrance stays clear after expansion');
  // The crowd sits at two long tables, never in a back office.
  assert.equal(office.floors().find(f => f.id === 'herdr-other')!.plan.wing, 0);
  assert.deepEqual(office.floors().find(f => f.id === 'herdr-other')!.plan.state().table, { sides: 35, head: false });
  assert.ok(office.floors().every(f => f.workers.list().length === 0));
  // Only reads: the lists (also the other machines', for the castle's tables, and which machines there are) and pane text.
  const read = (a: string[]): boolean => a[0] === '--machine' ? read(a.slice(2)) : (a[0] === 'agent' || a[0] === 'workspace' || a[0] === 'tab' || a[0] === 'machine') ? a[1] === 'list' : a[0] === 'pane' && a[1] === 'read';
  assert.ok(calls.every(read));
});

test('dispatch tail skips history, preserves partial Unicode records and drains bursts across rotation', async t => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'office-dispatch-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const file = path.join(home, 'events.jsonl');
  const line = (n: number) => JSON.stringify({ type: 'dispatch', target: `执行者${n}`, task: '任务', actual: { model: 'fixture-model' }, ts: 42 }) + '\n';
  writeFileSync(file, line(0));
  const tail = new DispatchTail(file); assert.deepEqual(await tail.read(), []);
  const data = Buffer.from(line(1)); const split = data.indexOf(Buffer.from('执行')) + 1;
  appendFileSync(file, data.subarray(0, split)); assert.deepEqual(await tail.read(), []);
  appendFileSync(file, data.subarray(split)); appendFileSync(file, [2, 3, 4, 5].map(line).join(''));
  assert.deepEqual((await tail.read()).map(e => e.target), ['执行者1', '执行者2', '执行者3']);
  assert.deepEqual((await tail.read()).map(e => e.target), ['执行者4', '执行者5']);
  renameSync(file, file + '.old'); writeFileSync(file, line(6));
  assert.equal((await tail.read())[0].target, '执行者6');
  assert.deepEqual(await tail.read(), []);
});

test('CLI observer default rejects non-loopback binding before starting services', () => {
  assert.throws(() => sourceConfig(['--host', '0.0.0.0']), /127.0.0.1/);
  assert.throws(() => sourceConfig(['--source', 'unknown']), /source/);
});

test('temporary panes have readable names when naming abstains, then accept a Chinese topic', async t => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'office-herdr-names-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const cfg = loadConfig(['--home', home, '--port', String(await freePort())]);
  cfg.source = 'herdr';
  let named: string | null = null;
  let calls = 0;
  const agents = [
    { pane_id: 'w1:p1', workspace_id: 'w1', name: 'handoff-ba2d81e3e4f34f46baf0', display_agent: 'handoff-ba2d81e3e4f34f46baf0' },
    { pane_id: 'w2:p1', workspace_id: 'w2', name: 'handoff-b2ce37c30fe6423ba3f7' },
  ];
  const office = await startServer(cfg, { herdr: { pollMs: 100_000, eventsFile: path.join(home, 'events.jsonl'), namer: async () => { calls++; return named; }, run: async args => {
    if (args[0] === 'agent') return JSON.stringify({ result: { agents } });
    if (args[0] === 'workspace') return JSON.stringify({ result: { workspaces: [{ workspace_id: 'w1', label: '接入测试' }, { workspace_id: 'w2', label: '' }] } });
    return '测试临时窗格';
  } } });
  t.after(() => office.shutdown());
  const all = office.floors().find(f => f.id === 'herdr-other')!;
  assert.deepEqual(office.herdr.workers(all).map(w => w.topic), ['接入测试', '临时窗格']);
  await new Promise(r => setTimeout(r, 30));
  assert.equal(calls, 2, 'both temporary panes enter naming');
  named = '中文命名验证';
  agents.push({ pane_id: 'w1:p3', workspace_id: 'w1', name: 'handoff-aaaaaaaaaaaaaaaaaaaa', display_agent: '' });
  await office.herdr.refresh();
  await new Promise(r => setTimeout(r, 30));
  await office.herdr.refresh();
  assert.equal(office.herdr.workers(all)[2].topic, '中文命名验证');
});

test('observer mode lets the office toys work and still refuses what starts, removes or types into employees', async t => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'office-herdr-play-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const cfg = loadConfig(['--home', home, '--port', String(await freePort())]);
  cfg.source = 'herdr';
  const calls: string[][] = [];
  const agents: HerdrAgent[] = [{ pane_id: 'w1:p1', workspace_id: 'w1', name: '主对话', agent: 'claude', agent_status: 'working' }];
  const office = await startServer(cfg, { herdr: { pollMs: 100_000, eventsFile: path.join(home, 'events.jsonl'), run: async args => {
    calls.push(args);
    if (args[0] === 'agent') return JSON.stringify({ result: { agents } });
    if (args[0] === 'workspace') return JSON.stringify({ result: { workspaces: [{ workspace_id: 'w1', label: '工作区一' }] } });
    return 'terminal';
  } } });
  t.after(() => office.shutdown());
  await Promise.all(office.floors().map(f => f.ready));
  const base = `http://127.0.0.1:${cfg.port}`;
  const ws = new WebSocket(base.replace('http', 'ws') + '/ws', { origin: base, headers: { cookie: await signedCookie(base, office) } });
  t.after(() => ws.terminate());
  const inbox: any[] = [];
  ws.on('message', raw => inbox.push(JSON.parse(raw.toString())));
  await new Promise<void>((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject); });
  const until = async (fn: () => boolean) => {
    const deadline = Date.now() + 3000;
    while (!fn() && Date.now() < deadline) await new Promise(r => setTimeout(r, 10));
    assert.ok(fn(), 'expected WebSocket response');
  };
  const send = (m: object) => ws.send(JSON.stringify(m));
  let pings = 0;
  /** Messages are handled in order, so once the pong is back everything sent before it has been handled. */
  const settle = async () => { const at = ++pings + 100; send({ t: 'ping', at }); await until(() => inbox.some(m => m.t === 'pong' && m.at === at)); };
  await until(() => inbox.some(m => m.t === 'welcome'));
  const toasts = () => inbox.filter(m => m.t === 'toast');

  // Sitting, the gong, the horn, carrying, emotes, the dog and the cat, the sky and a desk sign.
  for (const m of [
    { t: 'act', smoke: true }, { t: 'sit', seat: 'nowhere' }, { t: 'gong' }, { t: 'horn' },
    { t: 'carry', issue: 7, title: 'x' }, { t: 'emote', emote: 'wave' }, { t: 'dog.pet' }, { t: 'cat.pet' }, { t: 'ball.take' },
    { t: 'sky.clock', real: true }, { t: 'theme.set', pick: 'halloween' }, { t: 'desk.label', deskId: 'desk-1', text: 'Hello' },
  ]) send(m);
  await settle();
  assert.deepEqual(toasts().filter(m => m.level === 'warn' && /view-only/.test(m.text)), [], 'play is never refused');
  assert.ok(inbox.some(m => m.t === 'gong' && m.why === 'hit'), 'the gong rang');
  assert.ok(inbox.some(m => m.t === 'theme' && m.state.pick === 'halloween'), 'the theme changed');
  assert.ok(inbox.some(m => m.t === 'plan' && JSON.stringify(m.plan).includes('Hello')), 'the desk sign went up');

  // What a page sends by itself while a terminal is open is dropped without a word.
  for (const m of [{ t: 'term.resize', workerId: 'x', cols: 80, rows: 24 }, { t: 'term.typing', workerId: 'x' }, { t: 'changes.watch', workerId: 'x' }, { t: 'gh.refresh' }, { t: 'limits.refresh' }]) send(m);
  await settle();
  assert.deepEqual(toasts().filter(m => /view-only/.test(m.text)), [], 'quiet refusals bring no notice');

  // Starting, removing and typing are refused, three in a row bring one notice, and nothing reaches a pane.
  for (const m of [{ t: 'worker.spawn', deskId: 'desk-1' }, { t: 'worker.kill', workerId: 'x' }, { t: 'term.input', workerId: 'x', data: 'rm -rf\r' }, { t: 'gh.merge', number: 1, method: 'squash', deleteBranch: false }, { t: 'floor.add', repo: 'a/b' }]) send(m);
  await settle();
  assert.equal(toasts().filter(m => /view-only/.test(m.text)).length, 1);
  // Only reads: the lists (also the other machines', for the castle's tables, and which machines there are) and pane text.
  const read = (a: string[]): boolean => a[0] === '--machine' ? read(a.slice(2)) : (a[0] === 'agent' || a[0] === 'workspace' || a[0] === 'tab' || a[0] === 'machine') ? a[1] === 'list' : a[0] === 'pane' && a[1] === 'read';
  assert.ok(calls.every(read));
});

test('observer verdicts: staff-card and toy messages pass, employee and outside actions never do', () => {
  for (const t of ['sit', 'gong', 'horn', 'toss', 'carry', 'act', 'emote', 'theme.set', 'map.set', 'desk.label', 'desk.card', 'desk.reply']) assert.equal(observerVerdict(t), 'allow', t);
  for (const t of ['worker.spawn', 'worker.kill', 'worker.rebuild', 'worker.prompt', 'term.input', 'station.prompt', 'queue.add', 'meeting.start', 'gh.merge', 'gh.close', 'floor.add', 'notify.webhook', 'upgrade.start', 'not.a.message']) assert.notEqual(observerVerdict(t), 'allow', t);
  assert.equal(observerVerdict('term.resize'), 'quiet');
});
