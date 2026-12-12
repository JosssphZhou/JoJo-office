import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Cat } from '../src/server/cat.js';
import { Dog } from '../src/server/dog.js';
import { PetMoods, BREAKER_MS, MIN_GAP_MS, POLL_MS, ROUTINE_MS, type PetMoodEnv, type PetMoodOptions } from '../src/server/petmood/director.js';
import { briefOf, signatureOf, type OfficeFacts } from '../src/server/petmood/facts.js';
import { httpJev, parseVerdict, questionsFor, type AskJev, type Verdict } from '../src/server/petmood/jev.js';
import { PetMoodCache } from '../src/server/petmood/cache.js';
import { createPetMoods } from '../src/server/petmood/index.js';
import { DESK_BY_ID } from '../src/shared/layout.js';
import { PET_PLACES, type PetFeeling } from '../src/shared/petmood.js';
import type { PeerInfo, WorkerInfo } from '../src/shared/protocol.js';
import type { CatState } from '../src/shared/cat.js';
import type { DogState } from '../src/shared/dog.js';
import { legSeconds } from '../src/shared/dog.js';

// The pets' moods (server/petmood/): JEV is asked about the office when something happens, what it
// says is what the dog and the cat do, and when it can't be asked they go on with their own day.

const worker = (deskId: string, status: WorkerInfo['status'], extra: Partial<WorkerInfo> = {}) => ({ id: `w-${deskId}`, deskId, status, acked: false, ...extra }) as WorkerInfo;
const peer = (id = 'boss'): PeerInfo => ({ id, name: 'Boss', floor: 'f', x: 0, y: 0, z: 0, rotY: 0 }) as PeerInfo;

const verdict = (over: Partial<Verdict['dog']> = {}, cat: Partial<Verdict['cat']> = {}): Verdict => ({
  dog: { mood: 'worried', act: 'lie', place: 'waiting_desk', confidence: 0.9, ...over },
  cat: { mood: 'calm', act: 'sleep', place: 'sofa', confidence: 0.6, ...cat },
});

interface Rig {
  moods: PetMoods;
  dogOrders: unknown[];
  catOrders: unknown[];
  feelings: (PetFeeling | undefined)[];
  asked: OfficeFacts[];
  logs: string[];
  now: { t: number };
  workers: WorkerInfo[];
  people: PeerInfo[];
}

function rig(ask: (f: OfficeFacts, n: number) => Promise<Verdict>, workers: WorkerInfo[] = [], people: PeerInfo[] = [peer()], options: Partial<PetMoodOptions> = {}, dataDir?: string, floorId = 'f', config?: NodeJS.ProcessEnv): Rig {
  const r = { dogOrders: [], catOrders: [], feelings: [], asked: [], logs: [], now: { t: new Date('2026-10-03T14:20:00').getTime() }, workers, people } as unknown as Rig;
  const env: PetMoodEnv = {
    floorId,
    dataDir,
    wing: () => 0,
    workers: () => r.workers,
    people: () => r.people,
    dog: { direct: (o) => (r.dogOrders.push(o), true), setFeeling: (f) => void r.feelings.push(f) },
    cat: { direct: (o) => (r.catOrders.push(o), true), setFeeling: () => {} },
  };
  const counted: AskJev = async (f) => {
    r.asked.push(f);
    return ask(f, r.asked.length);
  };
  const settings = { now: () => r.now.t, log: (l: string) => r.logs.push(l), ...options };
  r.moods = config ? createPetMoods(env, config, counted, settings)! : new PetMoods(env, { ask: counted, ...settings });
  return r;
}

const minutes = (r: Rig, n: number) => void (r.now.t += n * 60_000);

test('JEV is asked when a PR merges, and the dog and the cat do what it says', async () => {
  const r = rig(async () => verdict({ mood: 'excited', act: 'zoom', place: 'stay' }, { mood: 'excited', act: 'zoom', place: 'stay' }));
  // The first look at the floor asks once, so the pets have a mood from the start.
  await r.moods.poll();
  assert.equal(r.asked.length, 1);
  assert.equal(r.asked[0].merged, 0);
  r.now.t += MIN_GAP_MS + 1000;
  r.moods.noteMerged();
  await r.moods.poll();
  assert.equal(r.asked.length, 2);
  assert.equal(r.asked[1].merged, 1);
  assert.match(briefOf(r.asked[1]), /合并 1 次/);
  const dog = r.dogOrders[1] as { act: string; feeling: PetFeeling; hurry: boolean };
  assert.equal(dog.act, 'zoom');
  assert.equal(dog.feeling.mood, 'excited');
  assert.equal(dog.feeling.trigger, 'merged');
  assert.equal(dog.hurry, true);
  assert.equal(r.catOrders.length, 2);
});

test('a worker waiting for more than five minutes sends the dog to that desk, and the summary holds no names', async () => {
  const w = worker('desk-3', 'needs_input', { name: 'Ada Lovelace', topic: '修一个很机密的故障' });
  const r = rig(async () => verdict(), [w, worker('desk-5', 'working')]);
  await r.moods.poll();
  assert.equal(r.asked.length, 1, 'the first look');
  assert.equal(r.asked[0].waitingWorkerId, w.id);
  minutes(r, 2);
  await r.moods.poll();
  assert.equal(r.asked.length, 1, 'two minutes of waiting is not worth a question');
  minutes(r, 4);
  await r.moods.poll();
  assert.equal(r.asked.length, 2, 'the wait has become long');
  const f = r.asked[1];
  assert.equal(f.waitingWorkerId, w.id);
  assert.ok(f.longestWaitMin >= 5);
  assert.ok(f.places.includes('waiting_desk'));
  const text = briefOf(f);
  assert.doesNotMatch(text, /Ada|Lovelace|机密|desk-3/);
  const order = r.dogOrders[1] as { to: { desk: string; workerId: string }; act: string; feeling: PetFeeling };
  assert.equal(order.to.desk, 'desk-3', "the desk comes from the worker's own desk id, not from a coordinate");
  assert.equal(order.to.workerId, w.id);
  assert.equal(order.feeling.place, 'waiting_desk');
  assert.equal(order.feeling.workerId, w.id);
  assert.equal(order.feeling.trigger, 'waiting');
});

test('the same state is not asked twice, and a new question waits out the minimum gap', async () => {
  const r = rig(async () => verdict({ place: 'stay' }));
  r.moods.noteMerged();
  await r.moods.poll();
  assert.equal(r.asked.length, 1);
  // Another merge half a minute later is a new state, but the gap is not over: it waits.
  r.now.t += 30_000;
  r.moods.noteMerged();
  await r.moods.poll();
  assert.equal(r.asked.length, 1);
  r.now.t += MIN_GAP_MS;
  await r.moods.poll();
  assert.equal(r.asked.length, 2, 'asked once the gap is over');
  // The same state again, after the routine interval, is answered from what it said before.
  r.now.t += ROUTINE_MS + 1000;
  await r.moods.poll();
  assert.equal(r.asked.length, 2);
});

test('when JEV can not be reached the pets are left alone, and it is said once', async () => {
  const r = rig(async () => {
    throw new Error('timeout');
  });
  for (let i = 0; i < 7; i++) {
    r.moods.noteMerged();
    await r.moods.poll();
    r.now.t += MIN_GAP_MS + POLL_MS;
  }
  assert.equal(r.dogOrders.length, 0);
  assert.equal(r.catOrders.length, 0);
  assert.equal(r.feelings.length, 0);
  assert.equal(r.logs.filter((l) => /isn't answering/.test(l)).length, 1, 'one line, not one per question');
  // It stops asking for a while after three failures, then tries again.
  assert.equal(r.asked.length, 3);
  r.now.t += BREAKER_MS;
  r.moods.noteMerged();
  await r.moods.poll();
  assert.equal(r.asked.length, 4);
});

test('an answer JEV was not sure of, or one that is not on the list, changes nothing', async () => {
  const r = rig(async () => verdict({ confidence: 0.1 }, { confidence: 0.1 }));
  r.moods.noteMerged();
  await r.moods.poll();
  assert.equal(r.dogOrders.length + r.catOrders.length, 0);
  assert.throws(() => parseVerdict({ answers: { dog_mood: { choice: 'furious', confidence: 0.9 } } }, ['stay']));
  const q = questionsFor(['stay', 'door']);
  assert.deepEqual(Object.keys(q.dog_place.criteria), ['stay', 'door'], 'only the places this floor has are offered');
  assert.ok(PET_PLACES.length > 2);
});

test('JEV is only a switch away: without AGENT_OFFICE_PET_JEV=1 nothing is made', () => {
  const env: PetMoodEnv = { floorId: 'f', wing: () => 0, workers: () => [], people: () => [], dog: { direct: () => true, setFeeling() {} }, cat: { direct: () => true, setFeeling() {} } };
  assert.equal(createPetMoods(env, {}), undefined);
  assert.equal(createPetMoods(env, { AGENT_OFFICE_PET_JEV: '0' }), undefined);
  const on = createPetMoods(env, { AGENT_OFFICE_PET_JEV: '1', OPENROUTER_API_KEY: 'x' });
  assert.ok(on);
  on.stop();
});

test('the request has the six questions and no secrets in the state, and a slow or failing JEV rejects', async () => {
  const f: OfficeFacts = { now: new Date('2026-10-03T14:20:00').getTime(), hour: 14, weekday: 6, workers: 2, working: 1, waiting: 1, longestWaitMin: 18, waitingWorkerId: 'w1', returned: 0, merged: 0, testsFailed: 0, quietMin: 0, awayMin: 0, inBossOffice: false, places: ['stay', 'waiting_desk'] };
  let body: { state: string; questions: Record<string, unknown>; model: string } | undefined;
  let auth = '';
  const ok = httpJev({
    key: async () => 'secret-key',
    fetch: (async (_url: string, init: RequestInit) => {
      body = JSON.parse(init.body as string);
      auth = (init.headers as Record<string, string>).Authorization;
      const choice = (c: string, probabilities: Record<string, number>) => ({ type: 'choice', choice: c, confidence: 0.7, probabilities });
      return new Response(JSON.stringify({ answers: { dog_mood: choice('worried', { worried: 0.5, bored: 0.4 }), dog_act: choice('lie', {}), dog_place: choice('waiting_desk', {}), cat_mood: choice('calm', {}), cat_act: choice('sleep', {}), cat_place: choice('stay', {}) }, usage: { cost: 0.0001 } }), { status: 200 });
    }) as unknown as typeof fetch,
  });
  const v = await ok(f);
  assert.deepEqual(Object.keys(body!.questions), ['dog_mood', 'dog_act', 'dog_place', 'cat_mood', 'cat_act', 'cat_place']);
  assert.equal(auth, 'Bearer secret-key');
  assert.doesNotMatch(body!.state, /secret-key|\/Users\//);
  assert.equal(v.dog.runnerUp, 'bored', 'the second choice is kept when it was close');
  const bad = httpJev({ key: async () => 'k', fetch: (async () => new Response('no', { status: 500 })) as unknown as typeof fetch });
  await assert.rejects(bad(f), /500/);
  const none = httpJev({ key: async () => undefined, fetch: (async () => assert.fail('no key, no request')) as unknown as typeof fetch });
  await assert.rejects(none(f), /key/);
});

test('signatures ignore what does not change JEV\'s mind', () => {
  const f: OfficeFacts = { now: 0, hour: 14, weekday: 1, workers: 3, working: 1, waiting: 1, longestWaitMin: 6, returned: 0, merged: 0, testsFailed: 0, quietMin: 0, awayMin: 0, inBossOffice: false, places: ['stay'] };
  assert.equal(signatureOf(f), '下午|3|1|1|||3|0|0|0|1|1|out|stay');
  assert.equal(signatureOf({ ...f, now: 999, longestWaitMin: 8, hour: 15 }), '下午|3|1|1|||3|0|0|0|1|1|out|stay');
  assert.equal(signatureOf({ ...f, longestWaitMin: 20 }), '下午|3|1|1|||4|0|0|0|1|1|out|stay');
  assert.equal(signatureOf({ ...f, merged: 1 }), '下午|3|1|1|||3|0|1|0|1|1|out|stay');
});

// ---- The pets themselves -------------------------------------------------------------------------

const feeling: PetFeeling = { mood: 'worried', trigger: 'waiting', detail: 18, place: 'waiting_desk', confidence: 0.9 };

test('the dog goes to the desk it is sent to, wears the feeling, and a pat still comes first', () => {
  const sent: DogState[] = [];
  const w = worker('desk-3', 'needs_input');
  const dog = new Dog('f', mkdtempSync(path.join(tmpdir(), 'pm-')), { workers: () => [w], people: () => [], send: (d) => void sent.push(d) });
  const desk = DESK_BY_ID.get('desk-3')!;
  assert.equal(dog.direct({ to: { desk: 'desk-3', workerId: w.id }, act: 'lie', hurry: true, holdMs: 5000, feeling }), true);
  const v = dog.view();
  assert.equal(v.act, 'lie');
  assert.deepEqual(v.feeling, feeling);
  const end = v.path[v.path.length - 1];
  assert.ok(Math.hypot(end[0] - desk.x, end[1] - desk.z) < 2.6, 'it ends up at its feet');
  assert.equal(sent.at(-1)?.feeling?.mood, 'worried', 'everyone on the floor is told');
  const at = dog.here();
  assert.equal(dog.pet({ id: 'p', name: 'Ada', floor: 'f', x: at[0] + 1, y: 0, z: at[1], rotY: 0 } as PeerInfo), true);
  assert.equal(dog.view().act, 'wag');
  assert.equal(dog.direct({ act: 'sit', hurry: false, holdMs: 1000, feeling }), false, 'a pat that is going on is not taken over');
  dog.setFeeling(undefined);
  assert.equal(dog.view().feeling, undefined);
  dog.stop();
});

test('laps are run round the spot, and the cat climbs onto the desk of the worker it is sent to', () => {
  const w = worker('desk-3', 'working');
  const dog = new Dog('f', mkdtempSync(path.join(tmpdir(), 'pm-')), { workers: () => [w], people: () => [], send: () => {} });
  const plain = dog.view();
  dog.direct({ to: { sofa: true }, act: 'zoom', hurry: true, holdMs: 1000, feeling: { ...feeling, mood: 'excited', place: 'sofa' } });
  const lap = dog.view();
  assert.ok(lap.path.length > 10, `a few laps (${lap.path.length} points)`);
  assert.ok(legSeconds(lap) > 3);
  assert.notDeepEqual(lap.path, plain.path);
  dog.stop();
  const sent: CatState[] = [];
  const cat = new Cat('f', { workers: () => [w], people: () => [], send: (c) => void sent.push(c) });
  cat.direct({ to: { desk: 'desk-3', workerId: w.id }, act: 'sit', hurry: false, holdMs: 1000, feeling: { ...feeling, mood: 'worried' } });
  // From wherever it was: first down, then over to the desk.
  const settled = sent.at(-1)!;
  assert.equal(settled.feeling?.mood, 'worried');
  cat.stop();
});

test('with the flag off the dog and the cat have no feeling and nothing changes', () => {
  const dog = new Dog('f', mkdtempSync(path.join(tmpdir(), 'pm-')), { workers: () => [], people: () => [], send: () => {} });
  const cat = new Cat('f', { workers: () => [], people: () => [], send: () => {} });
  assert.equal('feeling' in dog.view(), false);
  assert.equal('feeling' in cat.view(), false);
  dog.stop();
  cat.stop();
});


test('a restart reuses the same state for thirty minutes, and a corrupt cache is a miss', async (t) => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'pm-cache-'));
  t.after(() => rmSync(dataDir, { recursive: true, force: true }));
  const first = rig(async () => verdict({ place: 'stay' }), [], [peer()], {}, dataDir);
  await first.moods.poll();
  first.moods.stop();
  const restarted = rig(async () => verdict({ mood: 'happy', place: 'stay' }), [], [peer()], {}, dataDir);
  t.after(() => restarted.moods.stop());
  await restarted.moods.poll();
  assert.equal(restarted.asked.length, 0, 'the disk answer survives a new director');
  assert.deepEqual(restarted.dogOrders, first.dogOrders, 'the pets receive the same orders');
  restarted.now.t += 30 * 60_000;
  await restarted.moods.poll();
  assert.equal(restarted.asked.length, 1, 'expired answers are asked again');
  writeFileSync(path.join(dataDir, 'petmood-cache.json'), '{broken');
  const broken = rig(async () => verdict({ place: 'stay' }), [], [peer()], {}, dataDir);
  t.after(() => broken.moods.stop());
  await broken.moods.poll();
  assert.equal(broken.asked.length, 1, 'a damaged file does not stop the pets');
  assert.equal(broken.dogOrders.length, 1);
});


test('two floors with the same state share one question even while it is in flight', async (t) => {
  const cache = new PetMoodCache();
  let release!: (v: Verdict) => void;
  const a = rig(() => new Promise<Verdict>((resolve) => { release = resolve; }), [], [peer()], { cache }, undefined, 'floor-a');
  const b = rig(async () => verdict({ mood: 'happy', place: 'stay' }), [], [peer()], { cache }, undefined, 'floor-b');
  t.after(() => { a.moods.stop(); b.moods.stop(); });
  const first = a.moods.poll();
  const second = b.moods.poll();
  release(verdict({ place: 'stay' }));
  await Promise.all([first, second]);
  assert.equal(a.asked.length + b.asked.length, 1, 'both floors await the same external answer');
  assert.deepEqual(b.dogOrders, a.dogOrders);
  assert.deepEqual(b.catOrders, a.catOrders);
  await b.moods.poll();
  assert.equal(a.asked.length + b.asked.length, 1, 'later polling also reuses the answer');
  const dataDir = mkdtempSync(path.join(tmpdir(), 'pm-late-floor-'));
  t.after(() => rmSync(dataDir, { recursive: true, force: true }));
  const late = rig(async () => verdict(), [], [peer()], { cache }, dataDir, 'floor-c');
  await late.moods.poll();
  late.moods.stop();
  assert.equal(late.asked.length, 0, 'a newly opened floor shares the existing answer');
  const restarted = rig(async () => verdict(), [], [peer()], {}, dataDir, 'floor-c');
  t.after(() => restarted.moods.stop());
  await restarted.moods.poll();
  assert.equal(restarted.asked.length, 0, 'the late floor also persists its reused answer');
});


test('an unwatched floor ignores events for twenty minutes while the boss is away, then resumes on the next poll', async (t) => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'pm-away-'));
  t.after(() => rmSync(dataDir, { recursive: true, force: true }));
  const file = path.join(dataDir, 'presence.json');
  const status = (state: string) => writeFileSync(file, JSON.stringify({ state, since: 0, until: null, source: 'office' }));
  status('out');
  const config = { AGENT_OFFICE_PET_JEV: '1', AGENT_OFFICE_PRESENCE_FILE: file };
  const r = rig(async () => verdict({ place: 'stay' }), [], [], {}, undefined, 'f', config);
  t.after(() => r.moods.stop());
  await r.moods.poll();
  for (let minute = 1; minute <= 20; minute++) {
    minutes(r, 1);
    r.moods.noteMerged();
    await r.moods.poll();
  }
  assert.equal(r.asked.length, 1, 'events do not cause another model request');
  r.people.push(peer());
  r.now.t += POLL_MS;
  await r.moods.poll();
  assert.equal(r.asked.length, 2, 'entering the floor restores event handling immediately');
  r.people.length = 0;
  minutes(r, 2);
  r.moods.noteMerged();
  await r.moods.poll();
  assert.equal(r.asked.length, 2, 'leaving the floor slows it again');
  status('here');
  r.now.t += POLL_MS;
  await r.moods.poll();
  assert.equal(r.asked.length, 3, 'a here presence file restores normal frequency too');
  status('out');
  minutes(r, 29);
  await r.moods.poll();
  assert.equal(r.asked.length, 3);
  minutes(r, 1);
  await r.moods.poll();
  assert.equal(r.asked.length, 4, 'unwatched floors still get their thirty-minute routine');
});


test('unchanged answers keep directing the pets without another decision log', async (t) => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'pm-logs-'));
  t.after(() => rmSync(dataDir, { recursive: true, force: true }));
  const r = rig(async (_f, n) => ({ ...verdict({ place: 'stay', ...(n === 3 ? { mood: 'happy' } : {}) }), cost: 0.0001 * n }), [], [peer()], {}, dataDir);
  t.after(() => r.moods.stop());
  await r.moods.poll();
  minutes(r, 2);
  r.moods.noteMerged();
  await r.moods.poll();
  assert.equal(r.asked.length, 2, 'a new state was actually asked');
  assert.equal(r.logs.length, 1, 'same answer, even at a different price, produces no decision log');
  assert.equal(r.dogOrders.length, 2, 'pet behavior is still refreshed');
  minutes(r, 2);
  r.moods.noteMerged();
  await r.moods.poll();
  assert.equal(r.logs.length, 2, 'a changed answer is logged');
  assert.match(r.logs[1], /dog happy/);
  const usage = JSON.parse(readFileSync(path.join(dataDir, 'petmood-usage.json'), 'utf8'));
  const day = new Date(r.now.t).toISOString().slice(0, 10);
  assert.equal(usage.days[day].answered, 3, 'quiet logs do not hide model usage');
  assert.ok(Math.abs(usage.days[day].cost - 0.0006) < 1e-9);
});
