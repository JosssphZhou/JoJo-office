import type { AudioCore } from '../../sound/core';
import { biquad, rand } from '../../sound/dsp';
import type { Pos } from '../../sound/places';

// ---- The dice ------------------------------------------------------------------------------------

/**
 * The dice clatter on the lobby's table: a short knock of bone on wood each time one lands (`hits`, seconds
 * from now), quieter as they settle. From the table, so you hear which way it is.
 */
export function diceClatter(a: AudioCore, at: Pos, hits: readonly number[]) {
  const ctx = a.ctx;
  if (!ctx) return;
  a.count('dice');
  const out = a.panner(at, 2.5, 1.1);
  out.connect(a.ambience);
  const t0 = ctx.currentTime + 0.02;
  hits.forEach((when, i) => {
    const t = t0 + when;
    const level = 0.45 * 0.75 ** i * rand(0.85, 1.1);
    // The click of the die's corner…
    const n = a.noise(a.buf.white);
    const tone = biquad(ctx, 'bandpass', rand(1900, 2700), 3.5);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(level, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
    n.connect(tone).connect(g).connect(out);
    n.start(t, rand(0, 1));
    n.stop(t + 0.09);
    // …and the table top under it answering low.
    a.blip(out, t, rand(320, 390), 0.8, 0.06, level * 0.5, 'triangle');
  });
}
