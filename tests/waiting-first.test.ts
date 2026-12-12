import test from 'node:test';
import assert from 'node:assert/strict';
import { NextUp } from '../src/client/nextup.js';
import type { WorkerInfo } from '../src/shared/protocol.js';
import { WaitingFirst, type AskFirst, type Waiter } from '../src/server/waiting-first/watch.js';
import { httpAskFirst } from '../src/server/waiting-first/ask.js';
import { createWaitingFirst } from '../src/server/waiting-first/index.js';

// Several workers with their hands up on one floor: the model is asked once who to answer first, a sure
// answer puts a badge over that one and sends N there first, and an unsure one changes nothing.

const MIN = 60_000;
const raised = (id: string, waitedMin: number, extra: Partial<WorkerInfo> = {}) =>
  ({ id, kind: 'agent', deskId: `d-${id}`, name: id, color: '#fff', status: 'needs_input', acked: false, waitingSince: 100 * MIN - waitedMin * MIN, createdBy: 'herdr', createdAt: 0, cols: 80, rows: 24, viewers: [], viewerIds: [], ...extra }) as WorkerInfo;

function rig(answer: (w: Waiter[]) => { choice: string; confidence: number } | undefined) {
  let workers: WorkerInfo[] = [];
  const asked: Waiter[][] = [];
  const sent: { floorId: string; workerId: string | null }[] = [];
  const ask: AskFirst = async (w) => {
    asked.push(w);
    return answer(w);
  };
  const watch = new WaitingFirst({ floors: () => [{ id: 'f', workers: () => workers }], send: (floorId, workerId) => sent.push({ floorId, workerId }) }, { ask, now: () => 100 * MIN, log: () => {} });
  return { watch, asked, sent, set: (w: WorkerInfo[]) => (workers = w) };
}

test('two hands up and a sure answer for the second: the message names him, and only his name, task, duty and wait were sent', async () => {
  const r = rig(() => ({ choice: 'B', confidence: 0.92 }));
  r.set([
    raised('w1', 25, { headLabel: { name: '文档措辞', task: '改标题' }, duty: 'dev', activity: '/Users/boss/secret 用哪个标题？' }),
    raised('w2', 6, { headLabel: { name: '登录故障', task: '修线上登录' }, duty: 'review', staff: { task: { name: '修复登录', token: 't', handoff: false } } }),
  ]);
  await r.watch.poll();
  assert.deepEqual(r.sent, [{ floorId: 'f', workerId: 'w2' }]);
  assert.equal(r.asked.length, 1);
  assert.deepEqual(r.asked[0], [
    { key: 'A', name: '文档措辞', task: '改标题', duty: '开发', waitedMin: 25 },
    { key: 'B', name: '登录故障', task: '修复登录', duty: '审查', waitedMin: 6 },
  ]);
  assert.equal(r.watch.first('f'), 'w2');
});

test('an answer 0.5 sure puts up no badge', async () => {
  const r = rig(() => ({ choice: 'B', confidence: 0.5 }));
  r.set([raised('w1', 12), raised('w2', 8)]);
  await r.watch.poll();
  assert.equal(r.asked.length, 1);
  assert.deepEqual(r.sent, []);
  assert.equal(r.watch.first('f'), null);
});

test('the same hands up are asked about once; someone joining asks again, and down to one clears the badge without asking', async () => {
  const r = rig((w) => ({ choice: w[w.length - 1].key, confidence: 0.95 }));
  r.set([raised('w1', 12), raised('w2', 8)]);
  await r.watch.poll();
  await r.watch.poll();
  // The same two, now with the first one acked: still the same hands, still not asked again.
  r.set([raised('w1', 12, { acked: true }), raised('w2', 8)]);
  await r.watch.poll();
  assert.equal(r.asked.length, 1);
  r.set([raised('w1', 12), raised('w2', 8), raised('w3', 1)]);
  await r.watch.poll();
  assert.equal(r.asked.length, 2);
  assert.equal(r.watch.first('f'), 'w3');
  r.set([raised('w1', 12), { ...raised('w2', 8), status: 'working' }, { ...raised('w3', 1), status: 'working' }]);
  await r.watch.poll();
  assert.equal(r.asked.length, 2);
  assert.deepEqual(r.sent, [
    { floorId: 'f', workerId: 'w2' },
    { floorId: 'f', workerId: 'w3' },
    { floorId: 'f', workerId: null },
  ]);
});

test('with no key nothing is asked and nothing is badged', async () => {
  const r = rig(() => undefined);
  r.set([raised('w1', 12), raised('w2', 8)]);
  await r.watch.poll();
  assert.deepEqual(r.sent, []);
  let fetched = 0;
  const ask = httpAskFirst({ key: async () => undefined, fetch: (async () => (fetched++, new Response('{}'))) as typeof fetch });
  assert.equal(await ask([{ key: 'A', name: 'x', waitedMin: 1 }, { key: 'B', name: 'y', waitedMin: 2 }]), undefined);
  assert.equal(fetched, 0);
  assert.equal(createWaitingFirst({ floors: () => [], send: () => {} }, {}), undefined);
});

test('the request carries the brief and nothing from the terminal', async () => {
  let body = '';
  const ask = httpAskFirst({
    key: async () => 'k',
    fetch: (async (_url: string, init: RequestInit) => {
      body = String(init.body);
      return new Response(JSON.stringify({ answers: { first: { choice: 'A', confidence: 0.81 } }, usage: { cost: 0.00002 } }));
    }) as typeof fetch,
  });
  const got = await ask([
    { key: 'A', name: '登录故障', task: '修线上登录', duty: '开发', waitedMin: 6 },
    { key: 'B', name: '文档措辞', waitedMin: 25 },
  ]);
  assert.deepEqual(got, { choice: 'A', confidence: 0.81, cost: 0.00002 });
  assert.match(body, /登录故障/);
  assert.match(body, /6 分钟/);
  assert.doesNotMatch(body, /\/Users|secret/);
});

test('N goes to the badged worker first, then the rest in the order they raised their hands', () => {
  const workers = [raised('a', 30), raised('b', 20), raised('c', 10)];
  const n = new NextUp();
  assert.deepEqual([1, 2, 3, 4].map(() => n.next(workers, undefined, 'c')?.id), ['c', 'a', 'b', 'c']);
  const plain = new NextUp();
  assert.deepEqual([1, 2, 3].map(() => plain.next(workers, undefined, null)?.id), ['a', 'b', 'c']);
});
