import test from 'node:test';
import assert from 'node:assert/strict';
import { FramePacer } from '../src/client/framerate.js';
import { renderPolicy } from '../src/client/render-policy.js';

// Regression: standing in the office watching it, two seconds after the last key or mouse move, drew 8
// frames a second, so people walking across it jumped: choppier than with a terminal focused beside it.
// Now it's drawn as when another window has the focus: 60 frames a second, 30 on battery and in the
// terminal browser (framerate.ts).

/** Frames drawn in ten seconds of a 144 Hz display, in the focused window, with nothing pressed. */
function untouched(p: FramePacer): number {
  let frames = 0;
  for (let n = 0; n < 1440; n++) {
    const now = 5000 + n * 1000 / 144;
    if (p.due(now, p.interval(now, false, true, false))) frames++;
  }
  return frames;
}

test('a focused office with nothing pressed draws 60 frames a second, 30 on battery, and 1 once hidden', () => {
  for (const [terminal, fps] of [[false, 60], [true, 30]] as const) {
    const plugged = untouched(new FramePacer(renderPolicy(terminal, 'high')));
    assert.ok(Math.abs(plugged - fps * 10) <= 5, `${plugged} frames untouched, terminal mode ${terminal}`);
    const battery = new FramePacer(renderPolicy(terminal, 'high'));
    battery.battery = true;
    const onBattery = untouched(battery);
    assert.ok(Math.abs(onBattery - 300) <= 5, `${onBattery} frames untouched on battery, terminal mode ${terminal}`);
    assert.equal(battery.interval(20_000, true, true, false), 1000);
  }
  // A key after all that draws at once, at the full rate.
  const pacer = new FramePacer(renderPolicy(false, 'high'));
  untouched(pacer);
  pacer.wake(15_000);
  assert.equal(pacer.interval(15_000, false, true, false), 1000 / 60);
  assert.equal(pacer.due(15_000, 1000 / 60), true);
});
