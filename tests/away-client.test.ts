import test from 'node:test';
import assert from 'node:assert/strict';
import type { AwayStatus } from '../src/shared/away.js';
import type { AwayClientMsg, AwayView } from '../src/shared/protocol/away.js';
import { observerVerdict } from '../src/shared/observer.js';
import { AwayOutbox, BACK_GAP_MS, LEAVE_GRACE_MS, backAt, isBoss, isGone, keepsLit } from '../src/client/features/away/policy.js';
import { away as awaySlice } from '../src/client/state/slices/away.js';

// The boss's page and being away (features/away): what it sends, and only from the boss's own page on
// an office that keeps track of them.

const status = (state: AwayStatus['state'], until: number | null = null): AwayStatus => ({ state, since: 1, until, source: 'office' });
const view = (state: AwayStatus['state'], name = 'Demo Boss'): AwayView => ({ name, status: status(state) });

function outbox() {
  const sent: AwayClientMsg[] = [];
  return { box: new AwayOutbox((m) => sent.push(m)), sent };
}

test('only the boss, on an office that keeps track of them, is the boss', () => {
  assert.equal(isBoss(view('here'), 'Demo Boss'), true);
  assert.equal(isBoss(view('here'), ' Demo Boss '), true);
  assert.equal(isBoss(view('here'), '小林'), false);
  assert.equal(isBoss(null, 'Demo Boss'), false, 'the office not keeping track');
  assert.equal(isBoss(view('here', ''), ''), false, 'nobody crowned');
});

test('an employee at the front door gets no way out, and nothing they do sends away.*', () => {
  const { box, sent } = outbox();
  const v = view('out');
  box.saw(v, 0);
  assert.equal(box.doorOpens(v, '小林'), false);
  assert.equal(box.out(v, '小林', 'hour'), false);
  assert.equal(box.ride(view('here'), '小林'), false);
  box.touch(v, '小林', 60_000);
  assert.deepEqual(sent, []);
});

test('with the office not keeping track, the door has no way out and nothing is sent, even by the boss', () => {
  const { box, sent } = outbox();
  box.saw(null, 0);
  assert.equal(box.doorOpens(null, 'Demo Boss'), false);
  assert.equal(box.out(null, 'Demo Boss', 'hour'), false);
  assert.equal(box.ride(null, 'Demo Boss'), false);
  for (const now of [10_000, 50_000, 90_000]) box.touch(null, 'Demo Boss', now);
  assert.equal(keepsLit(null, 'Demo Boss'), false, 'the smoke break burns down as always');
  assert.deepEqual(sent, []);
});

test('the boss goes out the door and off on the bike, and not on the bike twice', () => {
  const { box, sent } = outbox();
  assert.equal(box.doorOpens(view('here'), 'Demo Boss'), true);
  assert.equal(box.out(view('here'), 'Demo Boss', 'halfday'), true);
  assert.equal(box.ride(view('here'), 'Demo Boss'), true);
  assert.equal(box.ride(view('ride'), 'Demo Boss'), false);
  assert.deepEqual(sent, [{ t: 'away.out', pick: 'halfday' }, { t: 'away.ride' }]);
});

test('a departure is confirmed once, only by a new matching server state for the requesting boss', () => {
  const { box } = outbox();
  const here = view('here');
  box.out(here, 'Demo Boss', 'hour', 100);
  assert.equal(box.confirmed(here, 'Demo Boss', 200), null, 'a rejected request leaves the state unchanged');
  assert.equal(box.confirmed(view('out'), 'Demo Boss', 300), null, 'an old state is not an acknowledgement');
  const out = { ...view('out'), status: { ...status('out'), since: 2 } };
  assert.equal(box.confirmed(out, 'Demo Boss', 400), 'out');
  assert.equal(box.confirmed(out, 'Demo Boss', 500), null, 'do not announce the same departure twice');
  box.ride(here, 'Demo Boss', 600);
  assert.equal(box.confirmed(out, 'Demo Boss', 700), null, 'another action does not confirm riding');
  const ride = { ...view('ride'), status: { ...status('ride'), since: 3 } };
  assert.equal(box.confirmed(ride, 'Demo Boss', 800), 'ride');
  box.out(here, 'Demo Boss', 'ride', 900);
  assert.equal(box.confirmed(ride, '小林', 1000), null, 'a renamed page does not announce the boss departure');
  box.out(here, 'Demo Boss', 'hour', 1100);
  assert.equal(box.confirmed(out, 'Demo Boss', 12000), null, 'a stale rejected request cannot confirm a later departure');
});

test('away.back goes at most once in 30 seconds, only while away, and not in the moment after leaving', () => {
  const { box, sent } = outbox();
  const here = view('here');
  box.saw(here, 0);
  box.touch(here, 'Demo Boss', 5_000);
  assert.deepEqual(sent, [], 'at the computer already');
  const out = view('out');
  box.saw(out, 10_000);
  box.touch(out, 'Demo Boss', 10_000 + LEAVE_GRACE_MS - 1);
  assert.deepEqual(sent, [], 'the click that left is still landing');
  box.touch(out, 'Demo Boss', 20_000);
  box.touch(out, 'Demo Boss', 20_100);
  box.touch(out, 'Demo Boss', 20_000 + BACK_GAP_MS - 1);
  assert.deepEqual(sent, [{ t: 'away.back' }], 'once, however much they do');
  box.touch(out, 'Demo Boss', 20_000 + BACK_GAP_MS);
  assert.equal(sent.length, 2, 'again 30 s on, if the office still says away');
});

test('away again soon after coming back can be ended at once: the 30 seconds are per time away', () => {
  const { box, sent } = outbox();
  box.saw(view('here'), 0);
  box.saw(view('smoke'), 1_000);
  box.touch(view('smoke'), 'Demo Boss', 5_000);
  box.saw(view('here'), 5_100);
  box.saw(view('smoke'), 8_000);
  box.touch(view('smoke'), 'Demo Boss', 8_000 + LEAVE_GRACE_MS);
  assert.deepEqual(sent, [{ t: 'away.back' }, { t: 'away.back' }], 'the second smoke ends too, well inside 30 s of the first back');
});

test('the boss smoking stays lit; anyone else, or the boss back, burns down', () => {
  assert.equal(keepsLit(view('smoke'), 'Demo Boss'), true);
  assert.equal(keepsLit(view('smoke'), '小林'), false);
  assert.equal(keepsLit(view('here'), 'Demo Boss'), false);
  assert.equal(keepsLit(view('out'), 'Demo Boss'), false);
});

test('the boss is out of sight out and on the bike; seen smoking, asleep and here', () => {
  assert.deepEqual((['here', 'smoke', 'out', 'ride', 'idle'] as const).map(isGone), [false, false, true, true, false]);
  assert.equal(backAt(null), '');
  assert.equal(backAt(Date.UTC(2026, 9, 3, 7, 5), (d) => `${d.getUTCHours()}:${String(d.getUTCMinutes()).padStart(2, '0')}`), '7:05');
});

test('the store has away from the floor it enters and from each away message; a floor without it is the office not keeping track', () => {
  const s = {} as { away: AwayView | null };
  const slice = awaySlice as unknown as { init(s: object): void; on: { away(s: object, m: object): string[] }; enter(s: object, v: object): string[] };
  slice.init(s);
  assert.equal(s.away, null);
  assert.deepEqual(slice.enter(s, { away: view('here') }), ['away']);
  assert.deepEqual(s.away, view('here'));
  assert.deepEqual(slice.on.away(s, { t: 'away', ...view('smoke') }), ['away']);
  assert.equal(s.away?.status.state, 'smoke');
  slice.enter(s, {});
  assert.equal(s.away, null);
});

test('a herdr office lets the boss\'s away.* through (the live office runs as one)', () => {
  for (const t of ['away.out', 'away.ride', 'away.back']) assert.equal(observerVerdict(t), 'allow', t);
});
