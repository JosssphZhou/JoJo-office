import type { AudioCore } from '../../sound/core';
import { envelope } from '../../sound/dsp';

/** A rising whistle when the flight kit takes off. */
export function copterTakeoff(a: AudioCore) {
  const ctx = a.ctx;
  if (!ctx) return;
  a.count('copterTakeoff');
  const t0 = ctx.currentTime + 0.01;
  const o = ctx.createOscillator();
  o.type = 'sine';
  o.frequency.setValueAtTime(600, t0);
  o.frequency.exponentialRampToValueAtTime(1500, t0 + 0.45);
  o.frequency.exponentialRampToValueAtTime(900, t0 + 1.0);
  const g = ctx.createGain();
  envelope(g.gain, t0, [
    [0.08, 0.09],
    [0.8, 0.07],
    [1.05, 0],
  ]);
  o.connect(g).connect(a.ambience);
  o.start(t0);
  o.stop(t0 + 1.1);
}
