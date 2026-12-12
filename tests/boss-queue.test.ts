import test from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import WebSocket from 'ws';
import { bossOffice, until } from './support/boss-queue-office.js';

const lastQueue = (inbox: any[]) => inbox.filter(m => m.t === 'boss.queue').at(-1)?.queue;
const noPrivate = (inbox: any[]) => inbox.every(m => !['boss.queue', 'boss.decision.doc', 'manager.attend'].includes(m.t));
const record = (step: string, result: unknown) => {
  if (process.env.BOSS_QUEUE_EVIDENCE) appendFileSync(process.env.BOSS_QUEUE_EVIDENCE, `${JSON.stringify({ step, result })}\n`);
};

test('boss enters the real WebSocket, reads the oldest decision, rejects forged ids, and sees changes', async t => {
  const f = await bossOffice(t);
  assert.equal((await fetch(f.base)).status, 200);
  const boss = await f.connect();
  const queue = lastQueue(boss.inbox);
  assert.deepEqual(queue.items.map((i: any) => i.kind), ['owl', 'decision', 'decision']);
  assert.deepEqual(queue.items.filter((i: any) => i.kind === 'decision').map((i: any) => [i.project, i.task, i.since]), [['测试项目', '较早任务', 100000], ['另一项目', '较新任务', 200000]]);
  assert.deepEqual(boss.welcome.bossQueue, queue);
  const floor = f.office.floors().find(floor => floor.def.name === '测试项目')!;
  assert.equal(boss.welcome.landing, floor.id);
  assert.ok(!JSON.stringify(queue).includes(f.home));
  record('进入隔离服务器：真实 HTTP 和 WebSocket 入口；项目、窗格和交回均为临时模拟数据', { http: 200, queue, landing: boss.welcome.landing });
  const id = queue.items[1].file;
  await boss.send({ t: 'boss.decision.open', id });
  await until(() => boss.inbox.some(m => m.t === 'boss.decision.doc' && m.id === id));
  assert.equal(boss.inbox.find(m => m.t === 'boss.decision.doc').body, f.body);
  record('老板打开较早任务：拿到交回全文', boss.inbox.find(m => m.t === 'boss.decision.doc'));
  const outside = path.join(f.home, 'secret.md'); writeFileSync(outside, 'PRIVATE-OUTSIDE-CONTENT');
  for (const forged of ['../../secret.md', outside, '测试项目/较早任务', '__proto__', { path: outside }]) await boss.send({ t: 'boss.decision.open', id: forged });
  await until(() => boss.inbox.filter(m => m.t === 'toast' && m.text === '这份待决策交回已不可用。').length === 5);
  assert.equal(boss.inbox.filter(m => m.t === 'boss.decision.doc').length, 1);
  assert.ok(!JSON.stringify(boss.inbox).includes('PRIVATE-OUTSIDE-CONTENT'));
  record('失败路径：伪造路径和 id 均拒绝，外部文件未返回', { denied: 5, documents: 1 });
  const manager = f.office.herdr.workers(floor).find(w => w.name === 'mgr-test')!;
  const worker = f.office.herdr.workers(floor).find(w => w.name === 'worker')!;
  assert.ok(boss.inbox.some(m => m.t === 'manager.attend' && m.manager === manager.id && m.worker === worker.id && m.active));
  record('员工举手：经理工作时收到照看事件，员工未进队列', boss.inbox.find(m => m.t === 'manager.attend'));
  f.agents[1].agent_status = 'idle'; await f.office.herdr.refresh();
  await until(() => boss.inbox.some(m => m.t === 'manager.attend' && m.worker === worker.id && !m.active));
  f.agents[0].agent_status = 'working'; await f.office.herdr.refresh();
  await until(() => lastQueue(boss.inbox).items.every((i: any) => i.kind !== 'owl'));
  writeFileSync(f.oldFile, '状态：已交回\n已经处理。'); await f.poll();
  await until(() => lastQueue(boss.inbox).items.length === 1);
  assert.equal(lastQueue(boss.inbox).items[0].project, '另一项目');
  record('交回改成已交回、主对话恢复工作：队列只剩另一项目', lastQueue(boss.inbox));
  await boss.send({ t: 'boss.decision.open', id });
  await until(() => boss.inbox.filter(m => m.t === 'toast' && m.text === '这份待决策交回已不可用。').length === 6);
  // The castle also discovers the other machines and reads their agent/tab lists; none may write to a pane.
  const read = (a: string[]): boolean => a[0] === '--machine'
    ? !!a[1] && ['agent', 'tab'].includes(a[2]) && a[3] === 'list'
    : ['agent', 'workspace', 'tab', 'machine'].includes(a[0]) ? a[1] === 'list' : a[0] === 'pane' && a[1] === 'read';
  assert.ok(f.calls.every(read), JSON.stringify(f.calls));
});

test('boss messages and documents reach only signed king sessions, not other accounts or forwarded observers', async t => {
  const f = await bossOffice(t, { native: true });
  const boss = await f.connect('测试老板', true);
  const other = await f.connect('其他人', true);
  const id = lastQueue(boss.inbox).items[0].file;
  assert.equal(other.welcome.bossQueue, undefined); assert.equal(other.welcome.landing, undefined);
  await other.send({ t: 'boss.decision.open', id }); assert.ok(noPrivate(other.inbox));
  writeFileSync(f.oldFile, '状态：已交回\n已处理'); await f.poll();
  await until(() => lastQueue(boss.inbox).items.length === 1); assert.ok(noPrivate(other.inbox));
  // An account name is authoritative even if the URL or profile claims to be the king.
  const invite = f.office.accounts.invite('test', 'member', '其他账号'); assert.equal(typeof invite, 'object');
  const account = await f.office.accounts.join((invite as any).token, '其他账号', 'account-test-only'); assert.equal(typeof account, 'object');
  const res = await fetch(f.base + '/api/login', { method: 'POST', headers: { origin: f.base, 'content-type': 'application/json' }, body: JSON.stringify({ name: '其他账号', password: 'account-test-only' }) });
  assert.equal(res.status, 200);
  const spoof = await f.connect('测试老板', res.headers.get('set-cookie')!.split(';')[0]);
  await spoof.send({ t: 'boss.decision.open', id }); assert.ok(noPrivate(spoof.inbox));
  record('权限检查：已登录老板收队列，其他会话和伪装老板的账号不收队列或文档', { boss: !!lastQueue(boss.inbox), other: noPrivate(other.inbox), spoof: noPrivate(spoof.inbox) });
  const local = await bossOffice(t);
  // A page passed on by a proxy is not this machine's own (herdr/mode.ts): it isn't let in at all.
  const ws = new WebSocket(local.base.replace('http', 'ws') + '/ws?name=' + encodeURIComponent('测试老板'), { origin: local.base, headers: { 'x-forwarded-for': '192.0.2.1' } });
  t.after(() => ws.terminate());
  const status = await new Promise<number>((resolve, reject) => {
    ws.once('unexpected-response', (_req, res) => { res.resume(); ws.terminate(); resolve(res.statusCode!); });
    ws.once('open', () => reject(new Error('a forwarded page must not get in')));
    ws.on('error', () => {});
  });
  assert.equal(status, 401);
});

test('symlinks, stale ids and non-first-line decisions never expose other files', async t => {
  const f = await bossOffice(t);
  const boss = await f.connect();
  const id = lastQueue(boss.inbox).items.find((i: any) => i.task === '较早任务').file;
  const saved = f.oldFile + '.saved'; renameSync(f.oldFile, saved);
  const outside = path.join(f.home, 'outside.md'); writeFileSync(outside, '状态：待决策\nPRIVATE-SYMLINK-CONTENT');
  symlinkSync(outside, f.oldFile);
  await boss.send({ t: 'boss.decision.open', id });
  await until(() => boss.inbox.some(m => m.t === 'toast' && m.text === '这份待决策交回已不可用。'));
  await f.poll(); await until(() => lastQueue(boss.inbox).items.filter((i: any) => i.kind === 'decision').length === 1);
  const external = path.join(f.home, 'external-task'); mkdirSync(external);
  writeFileSync(path.join(external, '交回.md'), '状态：待决策\nPRIVATE-LINKED-DIRECTORY');
  symlinkSync(external, path.join(f.roots, '测试项目', '任务', '链接任务'));
  f.handoff('测试项目', '首行非决策', '\n状态：待决策\n不应入队');
  f.handoff('测试项目', '正文含决策', '状态：已交回\n状态：待决策');
  await f.poll(); assert.equal(lastQueue(boss.inbox).items.filter((i: any) => i.kind === 'decision').length, 1);
  assert.ok(!JSON.stringify(boss.inbox).includes('PRIVATE-'));
  // A directory swapped after discovery must also be refused on open.
  const taskDir = path.dirname(f.newFile), parked = taskDir + '.saved'; renameSync(taskDir, parked); symlinkSync(external, taskDir);
  const next = lastQueue(boss.inbox).items.find((i: any) => i.kind === 'decision').file;
  await boss.send({ t: 'boss.decision.open', id: next });
  await until(() => boss.inbox.filter(m => m.t === 'toast' && m.text === '这份待决策交回已不可用。').length === 2);
  assert.equal(boss.inbox.filter(m => m.t === 'boss.decision.doc').length, 0);
});

test('landing uses oldest matching decision, then latest employee change, then lobby', async t => {
  const f = await bossOffice(t);
  const oldest = await f.connect();
  assert.equal(oldest.welcome.landing, f.office.floors().find(floor => floor.def.name === '测试项目')!.id);
  rmSync(f.oldFile); rmSync(f.newFile); await f.poll();
  await new Promise(r => setTimeout(r, 5)); f.agents[2].agent_status = 'working'; await f.office.herdr.refresh();
  const recent = await f.connect();
  assert.equal(recent.welcome.landing, oldest.welcome.landing);
  await new Promise(r => setTimeout(r, 5)); f.agents[3].agent_status = 'working'; await f.office.herdr.refresh();
  assert.equal((await f.connect()).welcome.landing, f.office.floors().find(floor => floor.def.name === '另一项目')!.id);
  f.agents.splice(1); await f.office.herdr.refresh();
  assert.equal((await f.connect()).welcome.landing, 'herdr-all');
});

test('production polling discovers changed and newly created decision files without herdr refresh', async t => {
  const f = await bossOffice(t, { timer: true, empty: true });
  const boss = await f.connect();
  assert.deepEqual(lastQueue(boss.inbox).items.map((i: any) => i.kind), ['owl']);
  const file = f.handoff('测试项目', '新建待决策', '状态：待决策\n新建任务。');
  await until(() => lastQueue(boss.inbox).items.some((i: any) => i.task === '新建待决策'));
  writeFileSync(file, '状态：已交回\n完成。');
  await until(() => lastQueue(boss.inbox).items.every((i: any) => i.kind !== 'decision'));
});

test('unset boss mode keeps existing welcome and worker hand behavior with no polling or private messages', async t => {
  const f = await bossOffice(t, { enabled: false });
  const boss = await f.connect();
  assert.equal(f.schedules(), 0); assert.equal(boss.welcome.landing, undefined); assert.equal(boss.welcome.bossQueue, undefined);
  const floor = f.office.floors().find(floor => floor.def.name === '测试项目')!;
  await boss.send({ t: 'floor.go', floor: floor.id });
  assert.ok(boss.inbox.find(m => m.t === 'floor.enter').workers.some((w: any) => w.name === 'worker' && w.status === 'needs_input' && !w.acked));
  await boss.send({ t: 'boss.decision.open', id: f.oldFile });
  f.agents[1].agent_status = 'idle'; await f.office.herdr.refresh(); await f.poll();
  assert.ok(noPrivate(boss.inbox));
  record('开关未设：原进楼数据、员工举手保留；未启动队列轮询', { schedules: f.schedules(), privateMessages: false, landing: boss.welcome.landing ?? null });
});
