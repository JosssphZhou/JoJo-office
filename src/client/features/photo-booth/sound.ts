import type { AudioCore } from '../../sound/core';
import { biquad } from '../../sound/dsp';
import type { Pos } from '../../sound/places';

// ---- The photo booth -------------------------------------------------------------------------------

/** A beep for each count, three, two, one: the same short tone, made here, from the booth, so the floor hears which way it is. */
export function photoBeep(a: AudioCore, at: Pos) {
  const ctx = a.ctx;
  if (!ctx) return;
  a.count('photo.beep');
  const out = a.panner(at, 3, 0.9);
  out.connect(a.alerts);
  a.blip(out, ctx.currentTime + 0.01, 1175, 1, 0.16, 0.16, 'sine');
}

/**
 * The shutter as the flash goes: a camera's click and clack, two quick knocks of noise through a narrow band, and the
 * flash's charge winding up high under them. From the booth.
 */
export function shutter(a: AudioCore, at: Pos) {
  const ctx = a.ctx;
  if (!ctx) return;
  a.count('photo.shutter');
  const out = a.panner(at, 3, 0.9);
  out.connect(a.alerts);
  const t0 = ctx.currentTime + 0.01;
  for (const [when, freq, level] of [
    [0, 3200, 0.5],
    [0.07, 1900, 0.38],
  ] as const) {
    const n = a.noise(a.buf.white);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0 + when);
    g.gain.exponentialRampToValueAtTime(level, t0 + when + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + when + 0.05);
    n.connect(biquad(ctx, 'bandpass', freq, 2.5)).connect(g).connect(out);
    n.start(t0 + when);
    n.stop(t0 + when + 0.06);
  }
  a.blip(out, t0 + 0.02, 2400, 2.6, 0.35, 0.05, 'sine');
}
