import type { AudioCore } from '../../sound/core';
import { rand } from '../../sound/dsp';
import type { Pos } from '../../sound/places';

// ---- The honor wall ----------------------------------------------------------------------------

/** The overtones of a big gong, without the stroke: [ratio to the lowest, loudness, seconds to die away]. */
const PARTIALS: [number, number, number][] = [
  [1, 0.7, 6],
  [1.51, 0.6, 4.8],
  [2.13, 0.45, 3.8],
  [2.66, 0.35, 3],
  [3.84, 0.2, 2],
];

/**
 * A milestone plaque on the honor wall lights up: the long ringing a gong leaves after it is struck, swelling in
 * softly with no stroke at the front, for the whole floor. From the wall, so you hear which way it is.
 */
export function honorChime(a: AudioCore, at: Pos) {
  a.unlock();
  const ctx = a.ctx;
  if (!ctx) return;
  if (ctx.state === 'suspended') void ctx.resume();
  a.count('honor.milestone');
  const out = a.panner(at, 8, 0.45);
  out.connect(a.alerts);
  const t0 = ctx.currentTime + 0.03;
  const f0 = 236 * rand(0.98, 1.02);
  for (const [ratio, amp, decay] of PARTIALS) {
    for (const cents of [-1, 1]) {
      const o = ctx.createOscillator();
      o.frequency.value = f0 * ratio;
      o.detune.value = cents * rand(2, 5);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(amp * 0.08, t0 + 0.35);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + decay);
      o.connect(g).connect(out);
      o.start(t0);
      o.stop(t0 + decay + 0.05);
    }
  }
}
