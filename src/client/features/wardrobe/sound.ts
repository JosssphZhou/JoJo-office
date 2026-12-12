import type { AudioCore } from '../../sound/core';
import { biquad, envelope } from '../../sound/dsp';
import type { Pos } from '../../sound/places';

// ---- The dressing room -----------------------------------------------------------------------------

/**
 * The curtain swept along its rail: a breath of noise, the hiss of cloth, fluttering as the folds go by,
 * for as long as it takes (`len` seconds). From the booth, so it's quieter the further off you are.
 */
export function curtainSwish(a: AudioCore, at: Pos, len: number) {
  a.unlock();
  const ctx = a.ctx;
  if (!ctx) return;
  if (ctx.state === 'suspended') void ctx.resume();
  a.count('wardrobe.swish');
  const out = a.panner(at, 1.4, 1.1);
  out.connect(a.ambience);
  const t0 = ctx.currentTime + 0.01;
  const cloth = a.noise(a.buf.white);
  const body = ctx.createGain();
  envelope(body.gain, t0, [
    [0.05, 0.2],
    [len * 0.6, 0.16],
    [len, 0],
  ]);
  // The folds going by: the hiss rises and falls quickly as the cloth bunches and lets go.
  const flutter = ctx.createOscillator();
  flutter.frequency.value = 17;
  const depth = ctx.createGain();
  depth.gain.value = 0.07;
  flutter.connect(depth).connect(body.gain);
  cloth.connect(biquad(ctx, 'highpass', 700, 0.7)).connect(biquad(ctx, 'bandpass', 2600, 0.6)).connect(body).connect(out);
  // The rings sliding along the brass rail, faint.
  const rings = a.noise(a.buf.white);
  const ringGain = ctx.createGain();
  envelope(ringGain.gain, t0, [
    [0.02, 0.05],
    [len, 0],
  ]);
  rings.connect(biquad(ctx, 'bandpass', 6200, 4)).connect(ringGain).connect(out);
  for (const s of [cloth, rings, flutter]) {
    s.start(t0);
    s.stop(t0 + len + 0.05);
  }
}

/** The curtain opening on a new look: a bright little bell, two notes up. */
export function revealDing(a: AudioCore, at: Pos) {
  a.unlock();
  const ctx = a.ctx;
  if (!ctx) return;
  if (ctx.state === 'suspended') void ctx.resume();
  a.count('wardrobe.ding');
  const out = a.panner(at, 2, 0.8);
  out.connect(a.ambience);
  const t0 = ctx.currentTime + 0.02;
  [
    [1318.5, 0, 0.32],
    [1975.5, 0.09, 0.26],
  ].forEach(([f, dt, level]) => a.clink(out, t0 + dt, f, level));
  // A soft shimmer under the bell, as a sparkle would sound.
  for (const [f, dt] of [
    [2637, 0.14],
    [3136, 0.2],
  ]) a.blip(out, t0 + dt, f, 1.02, 0.35, 0.05, 'sine');
}
