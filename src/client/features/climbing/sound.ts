import type { AudioCore } from '../../sound/core';
import { biquad, envelope, pick, rand } from '../../sound/dsp';

// The ladder: rungs, the hatch at the top, and your head on the ceiling.

/** Your hand closing on a steel rung: a soft clank. */
export function rung(a: AudioCore, soft = false) {
  const ctx = a.ctx;
  if (!ctx) return;
  a.count('rung');
  const t0 = ctx.currentTime + 0.005;
  const f = rand(820, 980) * (soft ? 0.7 : 1);
  a.blip(a.ambience, t0, f, 0.97, 0.12, soft ? 0.05 : 0.08);
  a.blip(a.ambience, t0, f * 2.71, 0.98, 0.06, 0.03);
  a.play(pick(a.buf.steps), { gain: 0.12, rate: rand(1.6, 1.9) });
}

/** A trapdoor at the ladder: creaking open, or banging shut. From where it is, so you hear it from across the room. */
export function hatch(a: AudioCore, at: { x: number; y: number; z: number }, open: boolean) {
  const ctx = a.ctx;
  if (!ctx) return;
  a.count(open ? 'hatchOpen' : 'hatchShut');
  const out = a.panner(at, 2, 1.1);
  out.connect(a.ambience);
  const t0 = ctx.currentTime + 0.01;
  if (open) {
    // A creaky hinge: a rough, wavering squeak.
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(420, t0);
    o.frequency.linearRampToValueAtTime(640, t0 + 0.18);
    o.frequency.linearRampToValueAtTime(380, t0 + 0.36);
    const wobble = ctx.createOscillator();
    wobble.frequency.value = 23;
    const depth = ctx.createGain();
    depth.gain.value = 40;
    wobble.connect(depth).connect(o.frequency);
    const g = ctx.createGain();
    envelope(g.gain, t0, [
      [0.04, 0.05],
      [0.3, 0.04],
      [0.4, 0],
    ]);
    o.connect(biquad(ctx, 'bandpass', 1400, 2.5)).connect(g).connect(out);
    for (const n of [o, wobble]) {
      n.start(t0);
      n.stop(t0 + 0.45);
    }
  } else a.play(pick(a.buf.steps), { gain: 0.5, rate: 0.62, dest: out });
}

/** Your head on the ceiling: the ladder doesn't go any higher. */
export function bonk(a: AudioCore) {
  if (!a.ctx) return;
  a.count('bonk');
  a.play(pick(a.buf.steps), { gain: 0.35, rate: 0.5 });
  a.blip(a.ambience, a.ctx.currentTime + 0.01, 180, 0.6, 0.18, 0.12);
}
