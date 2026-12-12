// E at the owl (features/owl/press.ts): it opens the main conversation's card the way a click on it
// does (the staff card's open), waits for it to land when it's out on an errand, and says so when there's
// no main conversation. The owl is installed for real, with the office around it faked.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import type { OwlView } from '../src/shared/protocol/owl.js';
import type { WorkerInfo } from '../src/shared/protocol.js';
import chinese from '../src/client/i18n/locales/zh-CN.json';

// The page's word that the owl is on, before the client's features are read.
(globalThis as Record<string, unknown>).window = { __OFFICE_FEATURES__: { owl: true } };
const { installOwl } = await import('../src/client/features/owl/index.js');
const { OwlPress, owlState } = await import('../src/client/features/owl/press.js');
const { PERCH_SPOT } = await import('../src/client/features/owl/world.js');
const { Interactions, Keys, Ticks, Usables } = await import('../src/client/core/registry.js');
const { store } = await import('../src/client/state/index.js');

const main = { id: 'herdr:w1:pM', kind: 'agent', deskId: '', name: '主对话', color: '#fff', status: 'working', acked: true, createdBy: 'herdr', createdAt: 0 } as WorkerInfo;
const owlView = (o: Partial<OwlView> = {}): OwlView => ({ workerId: main.id, worker: main, waiting: false, trip: null, ...o });

/** The owl in a faked office, with you standing by its perch, and the staff card's open logging whom it opened. */
function office() {
  const ticks = new Ticks();
  const interactions = new Interactions<never>();
  const usables = new Usables<{ kind: string; x: number; z: number; y?: number }, THREE.Object3D>();
  const opened: string[] = [];
  let card: string | undefined;
  const staffCard = { open: (id: string) => void (opened.push(id), (card = id)), openId: () => card };
  const pos = new THREE.Vector3(PERCH_SPOT.at.x + 0.8, 3, PERCH_SPOT.at.z + 0.4);
  const ctx = {
    scene: new THREE.Scene(),
    ticks,
    interactions,
    usables,
    player: { pos },
    inOffice: () => true,
    world: () => ({ desks: new Map() }),
    confetti: { burst() {} },
    messages: { on() {} },
    keys: new Keys(),
    settings: { owlKey: 'KeyZ' },
    office: { interactables: [] },
  };
  const owl = installOwl(ctx as never, { peers: { remotes: new Map() }, staffCard, pointer: { target: () => null }, worlds: { officeShape: () => 0 } } as never);
  let now = 1000;
  const frame = () => ticks.run({ dt: 1 / 60, now: (now += 16) } as never);
  const it = () => usables.lists().flat().find((i) => i.kind === 'owl')!;
  const pressE = () => (interactions as unknown as { use(it: unknown, key: string, note: null): void }).use(it(), 'E', null);
  return { owl, opened, staffCard, frame, it, pressE, pos, closeCard: () => (card = undefined) };
}

test('E by the owl opens the card a click on it opens: the staff card’s open, for the main conversation', () => {
  const o = office();
  store.apply({ t: 'owl', owl: owlView() });
  o.frame();
  assert.equal(o.it().kind, 'owl');
  o.pressE();
  assert.deepEqual(o.opened, [main.id]);
  // The click lands in the same open, for the same id: the staff card picks the owl's model by it.
  assert.equal(o.owl.pickable()?.id, main.id);
  const staffCard = readFileSync(path.join(import.meta.dirname, '../src/client/features/staffcard/index.ts'), 'utf8');
  assert.match(staffCard, /const owl = parts\.owl\?\.pickable\(\);[\s\S]*?if \(id\) open\(id\);/);
});

test('E while the owl is out on an errand doesn’t open the card, and opens it once it has landed', () => {
  const o = office();
  store.apply({ t: 'owl', owl: null });
  store.apply({ t: 'owl', owl: owlView({ trip: { id: 7, errand: 'collect', stops: [{ floor: '' }], ms: 1200, elapsed: 0 } }) });
  o.frame();
  o.pressE();
  o.frame();
  assert.deepEqual(o.opened, [], 'opened in flight');
  // Past the end of the errand (and its half second of settling): home, and the held press opens the card.
  store.owlStart = performance.now() - 5000;
  o.frame();
  assert.deepEqual(o.opened, [main.id]);
});

test('a press held in flight is dropped when you walk away from the perch before it lands', () => {
  const o = office();
  store.apply({ t: 'owl', owl: null });
  store.apply({ t: 'owl', owl: owlView({ trip: { id: 8, errand: 'deliver', stops: [{ floor: 'f1', workerId: 'w', deskId: 'd' }], ms: 1200, elapsed: 0 } }) });
  o.frame();
  o.pressE();
  o.pos.set(-5, 0, 5);
  o.frame();
  store.owlStart = performance.now() - 5000;
  o.pos.set(PERCH_SPOT.at.x + 0.8, 3, PERCH_SPOT.at.z + 0.4);
  o.frame();
  assert.deepEqual(o.opened, []);
});

test('with no main conversation, E only says so; the card opening for nobody counts as none', () => {
  const calls: string[] = [];
  const press = new OwlPress({ open: () => (calls.push('open'), false), missing: () => calls.push('missing') });
  press.press('missing');
  assert.deepEqual(calls, ['missing']);
  calls.length = 0;
  press.press('perch');
  assert.deepEqual(calls, ['open', 'missing']);
  assert.equal(owlState(false, true, true), 'missing');
  assert.equal(owlState(true, true, true), 'flying');
  assert.equal(owlState(true, true, false), 'waiting');
  assert.equal(owlState(true, false, false), 'perch');
  assert.equal(owlState(true, true, false, true), 'beside');
  assert.equal(owlState(true, false, true, true), 'flying');
});

test('the words for what it is up to are in the dictionary, and it wears no name tag', () => {
  const o = office();
  store.apply({ t: 'owl', owl: owlView({ waiting: true }) });
  o.frame();
  const zh = chinese.messages as Record<string, string>;
  assert.deepEqual(['Owl', 'Main conversation not found', 'Terminal'].map((k) => zh[k]), ['雪鸮', '找不到主对话', '终端']);
  let sprites = 0;
  o.owl.pickable()!.root.traverse((c) => void ((c as THREE.Sprite).isSprite && sprites++));
  assert.equal(sprites, 0);
});
