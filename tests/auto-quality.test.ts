import test from 'node:test';
import assert from 'node:assert/strict';
import { SlowFrames } from '../src/client/framerate.js';
import { AutoQuality } from '../src/client/features/quality/auto.js';
import type { Quality } from '../src/client/graphics-quality.js';

// Weak computers drop a graphics tier before being offered the 2D view (features/quality/auto.ts):
// the first frames pick a tier, and slow walking lowers it one step at a time, only while the
// player hasn't picked one themselves.

/** An AutoQuality whose actions are written down: every tier applied, and every 2D offer. */
function office(saved?: Quality) {
  const applied: Quality[] = [];
  let offered = 0;
  const auto = new AutoQuality(saved, { apply: (q) => applied.push(q), offer2d: () => offered++ });
  return { auto, applied, offered: () => offered };
}

/** Frames `dt` ms apart from `from` for `ms`, walking or not; when they ended. */
function run(auto: AutoQuality, from: number, ms: number, dt: number, walking = true): number {
  let at = from;
  for (; at < from + ms; at += dt) auto.frame(at, dt, walking);
  return at;
}

test('slow frames say so again after the tier is lowered, so it can be lowered once more', () => {
  const s = new SlowFrames();
  let at = 0, said = 0;
  for (; at < 20_000; at += 100) if (s.frame(at, 100)) said++;
  assert.equal(said, 1);
  s.again();
  for (; at < 60_000; at += 100) if (s.frame(at, 100)) said++;
  assert.equal(said, 2);
});

test('the first frames pick the tier: a fast computer keeps high, a slow one drops to low', () => {
  const fast = office();
  run(fast.auto, 0, 4000, 1000 / 60, false);
  assert.equal(fast.auto.quality, 'high');
  assert.equal(fast.auto.probing, false);
  assert.deepEqual(fast.applied, []);

  const slow = office();
  assert.equal(slow.auto.probing, true);
  run(slow.auto, 0, 4000, 55, false);
  assert.deepEqual(slow.applied, ['low']);
  assert.equal(slow.offered(), 0);
});

test('a 144 Hz display paced to 60 keeps high, though every other frame is 21 ms', () => {
  // 60 frames a second on 6.9 ms paints come 13.9 and 20.8 ms apart in turn (see FramePacer.due).
  const o = office();
  for (let at = 0, i = 0; at < 4000; i++) {
    const dt = i % 2 ? 1000 / 72 : 1000 / 48;
    at += dt;
    o.auto.frame(at, dt, false);
  }
  assert.equal(o.auto.probing, false);
  assert.deepEqual(o.applied, []);
});

test('a few shader-compile hitches in the first frames do not drop a fast computer', () => {
  const o = office();
  for (let at = 0, i = 0; at < 4000; i++) {
    const dt = i % 30 === 5 ? 400 : 1000 / 60;
    at += dt;
    o.auto.frame(at, dt, false);
  }
  assert.equal(o.auto.probing, false);
  assert.deepEqual(o.applied, []);
});

test('slow walking lowers one tier at a time, and offers 2D only once low is still slow', () => {
  const o = office();
  // A middling computer: the first frames keep high.
  let at = run(o.auto, 0, 4000, 1000 / 60, false);
  // Then a heavy floor: ten frames a second while walking.
  at = run(o.auto, at, 25_000, 100);
  assert.deepEqual(o.applied, ['medium']);
  assert.equal(o.offered(), 0);
  at = run(o.auto, at, 25_000, 100);
  assert.deepEqual(o.applied, ['medium', 'low']);
  assert.equal(o.offered(), 0);
  run(o.auto, at, 25_000, 100);
  assert.equal(o.offered(), 1);
  assert.deepEqual(o.applied, ['medium', 'low']);
});

test('a tier the player picked is never changed: slow frames offer 2D straight away', () => {
  const o = office('high');
  assert.equal(o.auto.probing, false);
  const at = run(o.auto, 0, 4000, 55, false);
  run(o.auto, at, 25_000, 100);
  assert.deepEqual(o.applied, []);
  assert.equal(o.auto.quality, 'high');
  assert.equal(o.offered(), 1);
});

test('picking a tier mid-visit stops the automatic changes', () => {
  const o = office();
  let at = run(o.auto, 0, 4000, 1000 / 60, false);
  o.auto.choose('high');
  at = run(o.auto, at, 25_000, 100);
  assert.deepEqual(o.applied, ['high']);
  assert.equal(o.offered(), 1);
  // Going back to automatic uses what the first frames picked.
  o.auto.choose(undefined);
  assert.equal(o.auto.manual, false);
  assert.equal(o.auto.quality, 'high');
});
