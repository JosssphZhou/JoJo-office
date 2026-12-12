import test from 'node:test';
import assert from 'node:assert/strict';
import { FramePacer } from '../src/client/framerate.js';
import { renderPolicy, terminalMode } from '../src/client/render-policy.js';

// Regression: a high-DPI Electron office used to render continuously, even without any interaction.
test('terminal mode caps high-DPI rendering and can explicitly opt out of Electron detection', () => {
  const p = renderPolicy(terminalMode('?tb=1', 'Chrome'));
  assert.equal(Math.min(3, p.pixelRatio), 1);
  assert.equal(p.shadowSize, 512);
  assert.equal(p.outlines, false);
  assert.equal(terminalMode('', 'Chrome Electron/40'), true);
  assert.equal(terminalMode('?tb=0', 'Chrome Electron/40'), false);
  assert.equal(terminalMode('', 'Chrome'), false);
});

test('continuous input on a 144 Hz display cannot bypass the 30 fps cap', () => {
  const p = new FramePacer(renderPolicy(true));
  let frames = 0;
  for (let n = 0; n < 1440; n++) {
    const now = n * 1000 / 144;
    p.wake(now);
    if (p.due(now, p.interval(now, false, true, false))) frames++;
  }
  assert.ok(frames >= 298 && frames <= 302, `${frames} frames in ten seconds`);
});

test('a hidden office slows down, but input immediately wakes it without a catch-up burst', () => {
  const p = new FramePacer(renderPolicy(true));
  assert.equal(p.interval(5000, false, true, false), 1000 / 30);
  assert.equal(p.interval(5000, false, false, false), 1000 / 30);
  assert.equal(p.interval(5000, true, false, false), 1000);
  p.due(5000, 1000);
  p.wake(5050);
  assert.equal(p.interval(5050, false, true, false), 1000 / 30);
  assert.equal(p.due(5050, 1000 / 30), true);
  assert.equal(p.due(5050, 1000 / 30), false);
  assert.equal(p.due(65000, 1000 / 30), true);
  assert.equal(p.due(65000, 1000 / 30), false);
});

test('uneven browser paints do not halve an already slow animation stream', () => {
  const p = new FramePacer(renderPolicy(true));
  let now = 0, frames = 0;
  for (let i = 0; i < 240; i++) {
    now += i % 2 === 0 ? 80 : 5;
    p.wake(now);
    if (p.due(now, p.interval(now, false, true, true))) frames++;
  }
  assert.ok(frames >= 160 && frames <= 240, `${frames} draws from 240 uneven paints`);
});

// Rebase regression: overview limits must share the pacer, even with continuous input.
test('overview owns its cadence regardless of local movement or window focus', () => {
  const p = new FramePacer(renderPolicy(false));
  let frames = 0;
  for (let n = 0; n < 1440; n++) {
    const now = n * 1000 / 144;
    p.wake(now);
    if (p.due(now, p.interval(now, false, true, false, 15))) frames++;
  }
  assert.ok(frames >= 148 && frames <= 152, `${frames} overview frames in ten seconds`);
  assert.equal(p.interval(12000, false, false, false, 8), 125);
  assert.equal(p.interval(12000, true, false, false, 30), 1000);
  const terminal = new FramePacer(renderPolicy(true));
  assert.equal(terminal.interval(12000, false, true, false, 30), 1000 / 30);
});

test('overview never takes the local cadence of standing still', () => {
  // The ordinary view draws 60 standing still, so a 30 here is the overview's own.
  const p = new FramePacer(renderPolicy(false));
  let frames = 0;
  for (let n = 0; n < 1440; n++) {
    const now = 5000 + n * 1000 / 144;
    if (p.due(now, p.interval(now, false, true, false, 30))) frames++;
  }
  assert.ok(frames >= 298 && frames <= 302, `${frames} stationary overview frames`);
});
