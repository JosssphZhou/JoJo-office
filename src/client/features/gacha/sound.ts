import type { AudioCore } from '../../sound/core';
import { biquad, rand } from '../../sound/dsp';
import type { Pos } from '../../sound/places';

// ---- The lobby's coin jar and capsule machine (features/gacha) -------------------------------------
// Made here, not downloaded, as the reception's bell is.

/** A coin landing in the jar: a bright "ding" of metal on metal, carried so the whole floor hears it. */
export function coinDing(a: AudioCore, at: Pos) {
  const ctx = a.ctx;
  if (!ctx) return;
  a.count('gacha.coin');
  const out = a.panner(at, 7, 0.45);
  out.connect(a.alerts);
  const t0 = ctx.currentTime + 0.01;
  // Two bright partials, the second a beat later, as a coin rings and settles.
  for (const [f, amp, decay, delay] of [
    [2350, 0.2, 0.7, 0],
    [3520, 0.12, 0.45, 0],
    [2790, 0.14, 0.6, 0.07],
  ] as const) {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(f, t0 + delay);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t0 + delay);
    g.gain.linearRampToValueAtTime(amp, t0 + delay + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + delay + decay);
    o.connect(g).connect(out);
    o.start(t0 + delay);
    o.stop(t0 + delay + decay + 0.05);
  }
}

/** A short burst of filtered noise from `out` at `t`: a click of plastic or metal. */
function click(a: AudioCore, out: AudioNode, t: number, freq: number, level: number, len = 0.03) {
  const ctx = a.ctx!;
  const n = a.noise(a.buf.white);
  const tone = biquad(ctx, 'bandpass', freq, 4);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(level, t + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  n.connect(tone).connect(g).connect(out);
  n.start(t, rand(0, 1));
  n.stop(t + len + 0.02);
}

/**
 * A draw, from the machine: the coins dropping into the slot, the crank's ratchet going round, the capsule tumbling
 * down the chute and the flap knocking open, then the pop of it opening. `at` seconds from now for each (see TURN).
 */
export function capsuleDraw(a: AudioCore, at: Pos, when: { coins: number; crank: readonly [number, number]; out: number; open: number }) {
  const ctx = a.ctx;
  if (!ctx) return;
  a.count('gacha.draw');
  const out = a.panner(at, 3, 1);
  out.connect(a.ambience);
  const t0 = ctx.currentTime + 0.02;
  // The coins into the slot.
  for (const dt of [when.coins - 0.12, when.coins]) a.blip(out, t0 + dt, rand(1900, 2300), 0.9, 0.08, 0.12);
  // The ratchet: a dozen clicks round the turn.
  const [c0, c1] = when.crank;
  for (let i = 0; i < 12; i++) click(a, out, t0 + c0 + ((c1 - c0) * i) / 12, rand(2600, 3200), 0.35);
  // The capsule down the chute, and the flap.
  for (let i = 0; i < 4; i++) click(a, out, t0 + when.out - 0.4 + i * 0.09, rand(700, 900), 0.3 * 0.8 ** i, 0.05);
  a.blip(out, t0 + when.out, 420, 0.7, 0.07, 0.3, 'triangle');
  // The pop: a quick rising bubble and a bright click.
  a.blip(out, t0 + when.open, 520, 2.6, 0.12, 0.35);
  click(a, out, t0 + when.open, 3800, 0.4, 0.04);
}

/** The flap rattling shut: not enough coins. */
export function flapRattle(a: AudioCore, at: Pos) {
  const ctx = a.ctx;
  if (!ctx) return;
  a.count('gacha.rattle');
  const out = a.panner(at, 2, 1.2);
  out.connect(a.ambience);
  const t0 = ctx.currentTime + 0.01;
  for (let i = 0; i < 3; i++) click(a, out, t0 + i * 0.07, rand(900, 1200), 0.32 * 0.75 ** i, 0.05);
}

/** Every prize is out: a little rising tune instead of a draw. */
export function allCollected(a: AudioCore, at: Pos) {
  const ctx = a.ctx;
  if (!ctx) return;
  a.count('gacha.cheer');
  const out = a.panner(at, 3, 1);
  out.connect(a.alerts);
  const t0 = ctx.currentTime + 0.02;
  [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => a.blip(out, t0 + i * 0.11, f, 1, 0.22, 0.18, 'triangle'));
}
