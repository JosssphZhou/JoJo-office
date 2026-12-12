import type { AudioCore } from '../../sound/core';
import type { Pos } from '../../sound/places';
import { RECEPTION } from '../../../shared/reception';

// ---- The service bell on the reception desk -------------------------------------------------------

/** Where the bell is: on the desk's front edge, at its north end. */
export const BELL_AT: Pos = { x: RECEPTION.x + RECEPTION.deep / 2 - 0.16, y: RECEPTION.top + 0.06, z: RECEPTION.bellZ };

/** A struck bell's overtones: [ratio to the lowest, loudness, seconds to die away]. Brighter and shorter than the gong's. */
const BELL_PARTIALS: [number, number, number][] = [
  [1, 1, 1.4],
  [2.32, 0.55, 0.9],
  [4.25, 0.32, 0.55],
  [6.8, 0.18, 0.3],
];

/**
 * Ding: someone tapped the service bell. Made here, not downloaded: a few bright partials from where the bell
 * stands, carried far enough that the whole floor hears it, as a call for whoever's about.
 */
export function bell(a: AudioCore) {
  a.unlock();
  const ctx = a.ctx;
  if (!ctx) return;
  if (ctx.state === 'suspended') void ctx.resume();
  a.count('reception.bell');
  const out = a.panner(BELL_AT, 6, 0.5);
  out.connect(a.alerts);
  const t0 = ctx.currentTime + 0.02;
  const f0 = 1480;
  for (const [ratio, amp, decay] of BELL_PARTIALS) {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(f0 * ratio, t0);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(0.22 * amp, t0 + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + decay);
    o.connect(g).connect(out);
    o.start(t0);
    o.stop(t0 + decay + 0.05);
  }
}
