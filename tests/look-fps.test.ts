import test from 'node:test';
import assert from 'node:assert/strict';
import { FramePacer, somethingMoves } from '../src/client/framerate.js';
import { renderPolicy } from '../src/client/render-policy.js';

// Standing still and only looking around draws 30 frames a second, and so does everything on battery
// (framerate.ts): a laptop's fan and charge, where 60 adds nothing you'd see.

/** Frames drawn in ten seconds of a 144 Hz display, with `input` at each paint. */
function draws(p: FramePacer, input: (now: number) => boolean | void): number {
  let frames = 0;
  for (let n = 0; n < 1440; n++) {
    const now = 5000 + n * 1000 / 144;
    const moving = input(now) === true;
    if (p.due(now, p.interval(now, false, true, moving))) frames++;
  }
  return frames;
}

test('moving the mouse while standing still draws 30 frames a second; walking draws 60', () => {
  const look = new FramePacer(renderPolicy(false, 'high'));
  // The mouse moves every 100 ms, the person doesn't.
  const looking = draws(look, (now) => { if (Math.round(now) % 100 < 7) look.wake(now, true); });
  assert.ok(looking >= 295 && looking <= 305, `${looking} frames looking around`);

  const walk = new FramePacer(renderPolicy(false, 'high'));
  const walking = draws(walk, () => true);
  assert.ok(walking >= 595 && walking <= 605, `${walking} frames walking`);

  // A key (opening a door, say) draws at the full rate too.
  const key = new FramePacer(renderPolicy(false, 'high'));
  key.wake(5000);
  assert.equal(key.interval(5000, false, true, false), 1000 / 60);
});

test('on battery, walking draws 30 frames a second too, unless the frames are being timed', () => {
  const p = new FramePacer(renderPolicy(false, 'high'));
  p.battery = true;
  const walking = draws(p, () => true);
  assert.ok(walking >= 295 && walking <= 305, `${walking} frames walking on battery`);
  // The first frames, timed to pick the graphics tier, still come at the full rate.
  assert.equal(p.interval(20_000, false, true, true, 0, true), 1000 / 60);
});

// A dog running in view must not lower main's watched rate: 60 plugged in, 30 on battery.
// Once it stops, a visible office keeps that rate; only a hidden tab drops to one frame per second.
test('a dog running in view preserves the watched rate, including on battery and without focus', () => {
  const p = new FramePacer(renderPolicy(false, 'high'));
  const t0 = 1_000_000;
  assert.equal(p.interval(t0, false, true, false), 1000 / 60, 'a visible office with no input stays smooth');
  somethingMoves(t0);
  assert.equal(p.interval(t0 + 100, false, true, false), 1000 / 60, 'a dog running does not lower the watched rate');
  assert.equal(p.interval(t0 + 100, false, false, false), 1000 / 60, 'a visible unfocused window keeps the watched rate');
  assert.equal(p.interval(t0 + 400, false, true, false), 1000 / 60, 'after the dog stops the visible window stays smooth');
  p.battery = true;
  assert.equal(p.interval(t0 + 100, false, true, false), 1000 / 30, 'on battery it keeps the look rate');
  assert.equal(p.interval(t0 + 100, false, false, false), 1000 / 30, 'an unfocused window on battery keeps the look rate');
  assert.equal(p.interval(t0 + 100, true, false, false), 1000, 'a hidden tab keeps its background limit');
});
