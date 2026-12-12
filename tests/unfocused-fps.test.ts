import test from 'node:test';
import assert from 'node:assert/strict';
import { FramePacer } from '../src/client/framerate.js';
import { renderPolicy } from '../src/client/render-policy.js';

// Regression: an office in view while another window has the focus (typing in a terminal beside it)
// drew 4 frames a second, so people walking across it jumped. Now it's drawn as when you're doing
// something: 60 frames a second, 30 on battery, and the terminal browser's own 30 (framerate.ts).

/** Frames drawn in ten seconds of a 144 Hz display, with nothing pressed and another window focused. */
function unfocused(p: FramePacer): number {
  let frames = 0;
  for (let n = 0; n < 1440; n++) {
    const now = 5000 + n * 1000 / 144;
    if (p.due(now, p.interval(now, false, false, false))) frames++;
  }
  return frames;
}

test('an office in view but not focused draws 60 frames a second, 30 on battery, and 1 once hidden', () => {
  for (const [terminal, fps] of [[false, 60], [true, 30]] as const) {
    const plugged = unfocused(new FramePacer(renderPolicy(terminal, 'high')));
    assert.ok(Math.abs(plugged - fps * 10) <= 5, `${plugged} frames unfocused, terminal mode ${terminal}`);
    const battery = new FramePacer(renderPolicy(terminal, 'high'));
    battery.battery = true;
    const onBattery = unfocused(battery);
    assert.ok(Math.abs(onBattery - 300) <= 5, `${onBattery} frames unfocused on battery, terminal mode ${terminal}`);
    // Minimized or behind another tab: still one tick a second, battery or not.
    assert.equal(battery.interval(20_000, true, false, false), 1000);
  }
});
