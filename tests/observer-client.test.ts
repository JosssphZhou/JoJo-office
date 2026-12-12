import test from 'node:test';
import assert from 'node:assert/strict';
import type { FloorInfo, ServerMsg } from '../src/shared/protocol.js';
import { Net } from '../src/client/net.js';
import { store } from '../src/client/state/index.js';
import { OBSERVER_NOTICE, observerVerdict } from '../src/shared/observer.js';
import { hiddenWhenObserving, interactionAvailable } from '../src/client/interaction.js';
import type { Interactable } from '../src/client/world/types.js';

const floor = (id: string, extra: Partial<FloorInfo> = {}) => ({ id, name: id, waiting: 0, people: 0, palette: 0, ...extra }) as FloorInfo;

test('removed golf messages cannot pass the observer policy', () => {
  assert.equal(observerVerdict('golf'), 'refuse');
});

/** A page connected to a socket that remembers what it was sent. */
function page() {
  const sent: string[] = [];
  const shown: ServerMsg[] = [];
  const net = new Net(() => ({ name: 'x', color: '#fff', look: { skin: 0, hair: 0, style: 0 } }), () => null);
  (net as unknown as { ws: object }).ws = { readyState: 1, send: (s: string) => sent.push(JSON.parse(s).t) };
  net.onMessage((m) => shown.push(m));
  return { net, sent, types: () => sent.slice(), notices: () => shown.filter((m) => m.t === 'toast') };
}

test('in a herdr observer the page sends play, keeps employee actions to itself, and shows the notice once', () => {
  (globalThis as { WebSocket?: unknown }).WebSocket ??= { OPEN: 1 };
  store.floors = [floor('herdr-all', { addedBy: 'herdr' })];
  store.floor = 'herdr-all';
  const { net, types, notices } = page();
  net.send({ t: 'act', smoke: true });
  net.send({ t: 'sit', seat: 'beanbag-1' });
  net.send({ t: 'worker.spawn', deskId: 'desk-1' });
  net.send({ t: 'term.input', workerId: 'w', data: 'ls\r' });
  net.send({ t: 'term.resize', workerId: 'w', cols: 80, rows: 24 });
  net.send({ t: 'gh.merge', number: 1, method: 'squash', deleteBranch: false });
  assert.deepEqual(types(), ['act', 'sit'], 'refused messages never leave the page');
  assert.equal(notices().length, 1, 'three refusals, one notice; the page-made request brings none');
  assert.equal((notices()[0] as { text: string }).text, OBSERVER_NOTICE);
});

test('the roof and garage, which are not in the floor list, are as view-only as the floors', () => {
  (globalThis as { WebSocket?: unknown }).WebSocket ??= { OPEN: 1 };
  store.floors = [floor('herdr-all', { addedBy: 'herdr' })];
  store.floor = '@roof';
  const { net, types, notices } = page();
  net.send({ t: 'horn' });
  net.send({ t: 'gh.merge', number: 1, method: 'squash', deleteBranch: false });
  assert.deepEqual(types(), ['horn']);
  assert.equal(notices().length, 1);
});

test('in the native office the page sends everything', () => {
  (globalThis as { WebSocket?: unknown }).WebSocket ??= { OPEN: 1 };
  store.floors = [floor('main')];
  store.floor = 'main';
  const { net, types, notices } = page();
  net.send({ t: 'worker.spawn', deskId: 'desk-1' });
  assert.deepEqual(types(), ['worker.spawn']);
  assert.equal(notices().length, 0);
});

test('the boards that hand out work are not offered while the office is view-only: the three by the north wall only open their lists', () => {
  const at = (kind: string) => ({ kind, x: 0, z: 0, radius: 1 }) as Interactable;
  assert.ok(hiddenWhenObserving('expand'));
  assert.equal(interactionAvailable(at('expand'), 'E', { room: false, note: null, carrying: false, observer: true }), false);
  // With the board agents' kiosks down (BOARD_KIOSKS), E at a board opens its read-only list (see tests/board-kiosks.test.ts).
  for (const kind of ['issues', 'pulls', 'queue']) {
    assert.ok(!hiddenWhenObserving(kind), kind);
    assert.equal(interactionAvailable(at(kind), 'E', { room: false, note: null, carrying: false, observer: true }), true, kind);
    assert.equal(interactionAvailable(at(kind), 'P', { room: false, note: null, carrying: false, observer: true }), false, kind);
  }
  for (const kind of ['issues', 'pulls', 'queue', 'expand']) {
    assert.equal(interactionAvailable(at(kind), 'E', { room: false, note: null, carrying: false, observer: false }), true, kind);
  }
  for (const kind of ['gong', 'jukebox', 'services']) assert.ok(!hiddenWhenObserving(kind), kind);
});

test('the meeting room is there to use while the office watches herdr: it shows the reviews, and calls no meeting', () => {
  const room = { kind: 'meeting', x: 0, z: 0, radius: 1 } as Interactable;
  assert.equal(hiddenWhenObserving('meeting'), false);
  assert.equal(interactionAvailable(room, 'E', { room: false, note: null, carrying: false, observer: true }), true);
  // Calling one is still refused by the office, and the page still does not send it.
  for (const t of ['meeting.start', 'meeting.stop', 'meeting.clear']) assert.equal(observerVerdict(t), 'refuse', t);
});
