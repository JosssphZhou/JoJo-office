import type { AudioCore } from '../../sound/core';
import { biquad, rand } from '../../sound/dsp';
import type { Pos } from '../../sound/places';

// ---- Calling the owl -----------------------------------------------------------------------------

/** A short two-note whistle from whoever calls the owl: a quick rise, then a longer fall, with a breath under it. */
export function owlWhistle(a: AudioCore, at: Pos) {
  const ctx = a.ctx;
  if (!ctx) return;
  a.count('owl.whistle');
  const out = a.panner(at, 2.5, 0.9);
  out.connect(a.ambience);
  const t = ctx.currentTime + 0.02;
  const f = 1750 * rand(0.97, 1.03);
  const tone = ctx.createOscillator();
  tone.type = 'sine';
  tone.frequency.setValueAtTime(f * 0.82, t);
  tone.frequency.exponentialRampToValueAtTime(f * 1.12, t + 0.1);
  tone.frequency.setValueAtTime(f * 1.12, t + 0.13);
  tone.frequency.setValueAtTime(f * 1.25, t + 0.2);
  tone.frequency.exponentialRampToValueAtTime(f * 0.86, t + 0.55);
  // A little wobble, as a whistle through the lips has.
  const wobble = ctx.createOscillator();
  wobble.frequency.value = 7;
  const depth = ctx.createGain();
  depth.gain.value = f * 0.012;
  wobble.connect(depth).connect(tone.frequency);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.16, t + 0.03);
  g.gain.exponentialRampToValueAtTime(0.05, t + 0.14);
  g.gain.exponentialRampToValueAtTime(0.16, t + 0.21);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
  tone.connect(g).connect(out);
  // The breath: a little hiss through a band around the note.
  const hiss = a.noise(a.buf.white, true);
  const band = biquad(ctx, 'bandpass', f, 3);
  const hg = ctx.createGain();
  hg.gain.setValueAtTime(0.0001, t);
  hg.gain.exponentialRampToValueAtTime(0.03, t + 0.03);
  hg.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
  hiss.connect(band).connect(hg).connect(out);
  for (const o of [tone, wobble, hiss]) {
    o.start(t);
    o.stop(t + 0.65);
  }
}

/** The owl's soft hoot as it brings you a new reply: two low, breathy notes, the second a little longer. */
export function owlHoot(a: AudioCore, at: Pos) {
  const ctx = a.ctx;
  if (!ctx) return;
  a.count('owl.hoot');
  const out = a.panner(at, 2.5, 0.9);
  out.connect(a.ambience);
  const f = 410 * rand(0.97, 1.03);
  for (const [start, long] of [[0.02, 0.22], [0.36, 0.42]] as const) {
    const t = ctx.currentTime + start;
    const tone = ctx.createOscillator();
    tone.type = 'sine';
    tone.frequency.setValueAtTime(f * 1.06, t);
    tone.frequency.exponentialRampToValueAtTime(f * 0.94, t + long);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.11, t + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, t + long);
    tone.connect(g).connect(out);
    // Breath under the note, as a hoot has.
    const hiss = a.noise(a.buf.white, true);
    const band = biquad(ctx, 'bandpass', f * 2, 2);
    const hg = ctx.createGain();
    hg.gain.setValueAtTime(0.0001, t);
    hg.gain.exponentialRampToValueAtTime(0.012, t + 0.05);
    hg.gain.exponentialRampToValueAtTime(0.0001, t + long);
    hiss.connect(band).connect(hg).connect(out);
    for (const o of [tone, hiss]) {
      o.start(t);
      o.stop(t + long + 0.05);
    }
  }
}
