import type { AudioCore } from '../../sound/core';
import { biquad, rand } from '../../sound/dsp';

// ---- The cat -------------------------------------------------------------------------------------

/** A small, sweet "mrrow" from where the cat is: a voice that rises, then falls, through a mouth that opens and closes. */
export function meow(a: AudioCore, x: number, z: number) {
  const ctx = a.ctx;
  if (!ctx) return;
  a.count('meow');
  const out = a.panner({ x, y: 0.5, z }, 1.6, 1);
  out.connect(a.ambience);
  const t = ctx.currentTime + 0.02;
  const f = 640 * rand(0.94, 1.08);
  const len = 0.62;
  const voice = ctx.createOscillator();
  voice.type = 'sawtooth';
  voice.frequency.setValueAtTime(f * 0.8, t);
  voice.frequency.exponentialRampToValueAtTime(f * 1.35, t + len * 0.35);
  voice.frequency.exponentialRampToValueAtTime(f * 0.7, t + len);
  // The "ee" in the middle and the "ow" at the end: the mouth's resonance sweeps up, then down.
  const mouth = biquad(ctx, 'bandpass', 1400, 2.2);
  mouth.frequency.setValueAtTime(900, t);
  mouth.frequency.linearRampToValueAtTime(2300, t + len * 0.35);
  mouth.frequency.linearRampToValueAtTime(1000, t + len);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.32, t + 0.07);
  g.gain.exponentialRampToValueAtTime(0.2, t + len * 0.6);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  voice.connect(mouth).connect(g).connect(out);
  voice.start(t);
  voice.stop(t + len + 0.03);
}
