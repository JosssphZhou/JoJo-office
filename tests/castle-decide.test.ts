import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import { CASTLE_FLOOR } from '../src/shared/castle.js';
import { lanOffice } from './support/lan-visitor-office.js';
import { signedCookie } from './support/visitor-auth.js';

const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
async function until(fn: () => boolean) {
  const end = Date.now() + 3000;
  while (!fn() && Date.now() < end) await wait(10);
  assert.ok(fn(), 'expected a real server response');
}
async function socket(t: { after(fn: () => void): void }, port: number, cookie?: string) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?name=老板`, { origin: `http://127.0.0.1:${port}`, headers: cookie ? { Cookie: cookie } : {} });
  const inbox: any[] = [];
  ws.on('message', raw => inbox.push(JSON.parse(raw.toString())));
  t.after(() => ws.terminate());
  await until(() => inbox.some(m => m.t === 'welcome'));
  return { inbox, send: (msg: object) => ws.send(JSON.stringify(msg)) };
}

test('a confirmed castle decision appends a record, advances the line and leaves both sources unchanged across restart', async t => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'castle-decide-'));
  const asks = path.join(dir, 'asks.md'), log = path.join(dir, 'decisions.jsonl');
  const task = path.join(dir, '项目', '任务', '上线选择');
  mkdirSync(task, { recursive: true });
  const source = path.join(task, '交回.md');
  const question = '1. 采用哪个方案？\n2. 什么时候发布？\n不再问\n';
  const handback = '状态：待决策\n\n问题：采用哪个方案？\n谁在等：工程经理\n\n## 选项\n- A：今天上线\n- B：明天上线（推荐）\n';
  writeFileSync(asks, question); writeFileSync(source, handback);
  const env = { AGENT_OFFICE_TASK_ROOTS: dir, AGENT_OFFICE_BOSS_ASKS: asks, AGENT_OFFICE_DECISION_LOG: log, AGENT_OFFICE_CASTLE_MACHINES: '' };
  const old = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  Object.assign(process.env, env);
  t.after(() => { for (const [key, value] of Object.entries(old)) if (value === undefined) delete process.env[key]; else process.env[key] = value; rmSync(dir, { recursive: true, force: true }); });
  const office = await lanOffice(); t.after(office.cleanup);
  const cookie = await signedCookie(`http://127.0.0.1:${office.port}`, office);
  await until(() => office.herdr.castle()?.state().decisions.length === 3);
  const boss = await socket(t, office.port, cookie);
  boss.send({ t: 'floor.go', floor: CASTLE_FLOOR });
  await until(() => boss.inbox.some(m => m.t === 'floor.enter'));
  const initial = boss.inbox.find(m => m.t === 'floor.enter').castle.decisions;
  assert.equal(initial.length, 3);
  const id = 'decision:' + initial.find((d: any) => d.from === 'handback').id;
  boss.send({ t: 'castle.decision.open', id });
  await until(() => boss.inbox.some(m => m.t === 'castle.decision.doc'));
  const doc = boss.inbox.find(m => m.t === 'castle.decision.doc');
  assert.equal(doc.canDecide, true);
  assert.equal(doc.options[0].text, 'B：明天上线');
  boss.send({ t: 'castle.decision.resolve', id, choice: doc.options[0].id });
  await until(() => boss.inbox.some(m => m.t === 'castle.decision.saved'));
  assert.equal(boss.inbox.find(m => m.t === 'castle.decision.saved').ok, true);
  await until(() => boss.inbox.some(m => m.t === 'castle.state' && m.state.decisions.length === 2));
  const record = JSON.parse(readFileSync(log, 'utf8').trim());
  assert.equal(record.id, initial.find((d: any) => d.from === 'handback').id);
  assert.equal(record.decision, 'B：明天上线');
  assert.equal(record.source, realpathSync(source)); // macOS tmpdir is a symlink to /private
  assert.ok(!Number.isNaN(Date.parse(record.time)));
  assert.equal(readFileSync(asks, 'utf8'), question);
  assert.equal(readFileSync(source, 'utf8'), handback);
  const restarted = await lanOffice(); t.after(restarted.cleanup);
  await until(() => restarted.herdr.castle()?.state().decisions.length === 2);
  const next = await socket(t, restarted.port);
  next.send({ t: 'floor.go', floor: CASTLE_FLOOR });
  await until(() => next.inbox.some(m => m.t === 'floor.enter'));
  assert.deepEqual(next.inbox.find(m => m.t === 'floor.enter').castle.decisions.map((d: any) => d.id), initial.filter((d: any) => d.from === 'ask').map((d: any) => d.id));
});

async function fixture(t: any, enabled = true, handback = false) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'castle-write-'));
  const asks = path.join(dir, 'asks.md'), log = path.join(dir, 'decisions.jsonl');
  writeFileSync(asks, '1. 选择发布时间\n2. 选择发布渠道\n');
  writeFileSync(log, '');
  const task = path.join(dir, '演示项目', '任务', '选项变化');
  const source = path.join(task, '交回.md');
  if (handback) { mkdirSync(task, { recursive: true }); writeFileSync(source, '状态：待决策\n\n## 选项\n- A：今天发布\n- B：明天发布（推荐）\n'); }
  const env = { AGENT_OFFICE_TASK_ROOTS: handback ? dir : '', AGENT_OFFICE_BOSS_ASKS: asks, AGENT_OFFICE_DECISION_LOG: enabled ? log : '', AGENT_OFFICE_CASTLE_MACHINES: '' };
  const old = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  Object.assign(process.env, env);
  t.after(() => { for (const [key, value] of Object.entries(old)) if (value === undefined) delete process.env[key]; else process.env[key] = value; rmSync(dir, { recursive: true, force: true }); });
  const office = await lanOffice(); t.after(office.cleanup);
  await until(() => office.herdr.castle()?.state().decisions.length === (handback ? 3 : 2));
  const cookie = await signedCookie(`http://127.0.0.1:${office.port}`, office);
  const boss = await socket(t, office.port, cookie);
  boss.send({ t: 'floor.go', floor: CASTLE_FLOOR });
  await until(() => boss.inbox.some(m => m.t === 'floor.enter'));
  const id = 'decision:' + boss.inbox.find(m => m.t === 'floor.enter').castle.decisions[0].id;
  return { dir, asks, log, office, boss, id, source };
}

async function barrier(s: Awaited<ReturnType<typeof socket>>) {
  const at = Math.random(); s.send({ t: 'ping', at });
  await until(() => s.inbox.some(m => m.t === 'pong' && m.at === at));
}

test('forged LAN visitor and anonymous observer decisions cannot change the log or the queue', async t => {
  const f = await fixture(t);
  const visitor = await socket(t, f.office.lanPort);
  const observer = await socket(t, f.office.port);
  observer.send({ t: 'floor.go', floor: CASTLE_FLOOR });
  await until(() => observer.inbox.some(m => m.t === 'floor.enter'));
  observer.send({ t: 'castle.decision.open', id: f.id });
  await until(() => observer.inbox.some(m => m.t === 'castle.decision.doc'));
  assert.equal(observer.inbox.find(m => m.t === 'castle.decision.doc').canDecide, false);
  for (const sender of [visitor, observer]) {
    sender.send({ t: 'castle.decision.resolve', id: f.id, text: 'FORGED_PRIVATE_DECISION', admin: true, signedIn: true, name: '老板', floor: CASTLE_FLOOR });
    await barrier(sender);
  }
  await wait(100);
  assert.equal(readFileSync(f.log, 'utf8'), '');
  assert.equal(f.office.herdr.castle()?.state().decisions.length, 2);
  assert.ok(!visitor.inbox.some(m => m.t.startsWith('castle.')));
  // Positive control: the same request through a real signed owner session must save.
  f.boss.send({ t: 'castle.decision.resolve', id: f.id, text: '明天发布' });
  await until(() => f.boss.inbox.some(m => m.t === 'castle.decision.saved' && m.ok));
  assert.equal(JSON.parse(readFileSync(f.log, 'utf8')).decision, '明天发布');
});

test('duplicate confirmations have one receipt; invalid choices and oversized text cannot write', async t => {
  const f = await fixture(t);
  for (const data of [{ text: 'x'.repeat(1001) }, { choice: 'not-an-option' }, { text: 'bad\u0000text' }]) {
    f.boss.inbox.length = 0;
    f.boss.send({ t: 'castle.decision.resolve', id: f.id, ...data });
    await until(() => f.boss.inbox.some(m => m.t === 'castle.decision.saved'));
    assert.equal(f.boss.inbox.find(m => m.t === 'castle.decision.saved').ok, false);
    assert.equal(readFileSync(f.log, 'utf8'), '');
  }
  const text = '<script>alert(1)</script>\n明天发布';
  f.boss.send({ t: 'castle.decision.resolve', id: f.id, text });
  f.boss.send({ t: 'castle.decision.resolve', id: f.id, text });
  await until(() => f.boss.inbox.filter(m => m.t === 'castle.decision.saved' && m.ok).length === 2);
  const lines = readFileSync(f.log, 'utf8').trim().split('\n');
  assert.equal(lines.length, 1);
  assert.equal(JSON.parse(lines[0]).decision, text);
  assert.equal(f.office.herdr.castle()?.state().decisions.length, 1);
  const remaining = 'decision:' + f.office.herdr.castle()!.state().decisions[0].id;
  f.boss.send({ t: 'castle.decision.resolve', id: remaining });
  await until(() => f.boss.inbox.filter(m => m.t === 'castle.decision.saved' && m.ok).length === 3);
  assert.equal(JSON.parse(readFileSync(f.log, 'utf8').trim().split('\n')[1]).decision, '');
});

test('without a configured decision log the card remains read-only and cannot save', async t => {
  const f = await fixture(t, false);
  f.boss.send({ t: 'castle.decision.open', id: f.id });
  await until(() => f.boss.inbox.some(m => m.t === 'castle.decision.doc'));
  assert.equal(f.boss.inbox.find(m => m.t === 'castle.decision.doc').canDecide, false);
  f.boss.send({ t: 'castle.decision.resolve', id: f.id, text: '无法保存' });
  await until(() => f.boss.inbox.some(m => m.t === 'castle.decision.saved'));
  assert.equal(f.boss.inbox.find(m => m.t === 'castle.decision.saved').ok, false);
  assert.equal(readFileSync(f.log, 'utf8'), '');
  assert.equal(f.office.herdr.castle()?.state().decisions.length, 2);
});

test('a failed save retains the item and sources, exposes no decision in logs, and permits retry', async t => {
  const f = await fixture(t);
  const { chmodSync } = await import('node:fs');
  const source = readFileSync(f.asks, 'utf8');
  const warnings: unknown[][] = [];
  t.mock.method(console, 'warn', (...args: unknown[]) => warnings.push(args));
  chmodSync(f.log, 0o400);
  f.boss.send({ t: 'castle.decision.resolve', id: f.id, text: 'PRIVATE_DECISION' });
  await until(() => f.boss.inbox.some(m => m.t === 'castle.decision.saved'));
  assert.equal(f.boss.inbox.find(m => m.t === 'castle.decision.saved').ok, false);
  assert.ok(f.boss.inbox.some(m => m.t === 'toast' && m.level === 'error'));
  assert.equal(f.office.herdr.castle()?.state().decisions.length, 2);
  assert.equal(readFileSync(f.log, 'utf8'), '');
  assert.equal(readFileSync(f.asks, 'utf8'), source);
  assert.deepEqual(warnings, []);
  chmodSync(f.log, 0o600);
  f.boss.send({ t: 'castle.decision.resolve', id: f.id, text: 'PRIVATE_DECISION' });
  await until(() => f.boss.inbox.some(m => m.t === 'castle.decision.saved' && m.ok));
  assert.equal(JSON.parse(readFileSync(f.log, 'utf8')).decision, 'PRIVATE_DECISION');
});

test('a signed member whose name is not the configured king remains read-only', async t => {
  const f = await fixture(t);
  const invite = f.office.accounts.invite('verification', 'member', '旁观员');
  assert.notEqual(typeof invite, 'string');
  const account = await f.office.accounts.join((invite as { token: string }).token, '旁观员', 'isolated-fixture-password');
  assert.notEqual(typeof account, 'string');
  const base = `http://127.0.0.1:${f.office.port}`;
  const response = await fetch(base + '/api/login', { method: 'POST', headers: { origin: base, 'content-type': 'application/json' }, body: JSON.stringify({ name: '旁观员', password: 'isolated-fixture-password' }) });
  assert.equal(response.status, 200);
  const member = await socket(t, f.office.port, response.headers.get('set-cookie')!.split(';')[0]);
  member.send({ t: 'floor.go', floor: CASTLE_FLOOR });
  await until(() => member.inbox.some(m => m.t === 'floor.enter'));
  member.send({ t: 'castle.decision.open', id: f.id });
  await until(() => member.inbox.some(m => m.t === 'castle.decision.doc'));
  assert.equal(member.inbox.find(m => m.t === 'castle.decision.doc').canDecide, false);
  member.send({ t: 'castle.decision.resolve', id: f.id, text: '伪造老板决定', role: 'admin' });
  await barrier(member); await wait(100);
  assert.equal(readFileSync(f.log, 'utf8'), '');
  assert.equal(f.office.herdr.castle()?.state().decisions.length, 2);
});


test('a changed source option cannot silently save a different decision from the one shown', async t => {
  const f = await fixture(t, true, true);
  f.boss.send({ t: 'castle.decision.open', id: f.id });
  await until(() => f.boss.inbox.some(m => m.t === 'castle.decision.doc'));
  const chosen = f.boss.inbox.find(m => m.t === 'castle.decision.doc').options[0];
  assert.equal(chosen.text, 'B：明天发布');
  const revised = readFileSync(f.source, 'utf8').replace('B：明天发布', 'B：下周发布');
  writeFileSync(f.source, revised);
  f.boss.send({ t: 'castle.decision.resolve', id: f.id, choice: chosen.id });
  await until(() => f.boss.inbox.some(m => m.t === 'castle.decision.saved'));
  assert.equal(f.boss.inbox.find(m => m.t === 'castle.decision.saved').ok, false);
  assert.equal(readFileSync(f.log, 'utf8'), '');
  assert.equal(readFileSync(f.source, 'utf8'), revised);
});
