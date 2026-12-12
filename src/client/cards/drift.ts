// How a card's laser and the layers inside it follow the way the card is moving (holo.ts, interior.ts). The
// card's own turning says which way that is, so a throw that carries on after you let go, and the spring that
// brings the card back face-on, move them as well. The laser's rainbow turns to run the way the card moves, slowly
// enough not to wobble, and flows along it; the layers inside trail behind on a soft spring and swing back as the
// card stops; and the faster the card turns, the further all of it goes.
import type { Motion } from './motion';

/** How fast the card turns, in radians a second, for three quarters of the full effect: a slow drag turns it
 * about 1, a quick one 3 to 6, a flick up to 24. */
const RUSH = 3;
/** How far the deepest layer trails at the most, in card widths. */
export const LAG = 0.07;
/** The trailing spring: how stiff (radians a second) and its damping ratio; under 1 it swings past and back. */
const LAG_STIFF = 8;
const LAG_DAMPING = 0.5;
/** How quickly the rainbow turns to run the way the card moves, per second, and the turning speeds between which
 * it starts to follow: slower than that it stays as it lies, so a resting pointer doesn't stir it. */
const STEER = 7;
const STEER_FROM = 0.15;
const STEER_FULL = 1.2;
/** How far the rainbow flows per radian the card turns its way, in card widths: about as far as the hand moves. */
const FLOW = 0.32;
/** The flow is kept within one length of the rainbow (holo.ts), where it looks the same. */
export const FLOW_PERIOD = 0.4;
/** How the rainbow runs before the card has first moved: up to the right. */
const FIRST_GRAIN = Math.PI / 4;
const STILL = 0.0005;
const SUBSTEP = 1 / 240;

const smoothstep = (from: number, to: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};
/** An angle between -π/2 and π/2: lines a half turn apart lie the same way. */
const wrapHalf = (a: number) => a - Math.PI * Math.round(a / Math.PI);

export class Drift {
  /** The way the rainbow runs, in radians from the card's x axis (y up); lines a half turn apart lie the same. */
  grain = FIRST_GRAIN;
  /** How far the rainbow has flowed along the grain, in card widths, within one FLOW_PERIOD. */
  flow = 0;
  /** How hard the card is moving, from 0 still to 1. */
  rush = 0;
  /** The way the card is moving, in card widths (x right, y up), each from -1 to 1; nothing while it is still. */
  readonly way = { x: 0, y: 0 };
  /** How far the deepest layer trails behind, in card widths (x right, y up). */
  readonly lag = { x: 0, y: 0 };
  private readonly lagV = { x: 0, y: 0 };

  /** Follows `card` on by `dt` seconds; false once everything has come to rest. */
  step(dt: number, card: Motion): boolean {
    // Dragging right turns the card's face right; dragging down tips its top toward you, which is down on the card.
    const mx = card.spinRate;
    const my = -card.tipRate;
    const speed = Math.hypot(mx, my);
    this.rush = Math.tanh(speed / RUSH);
    this.way.x = speed > 1e-4 ? mx / speed : 0;
    this.way.y = speed > 1e-4 ? my / speed : 0;
    const n = Math.max(1, Math.ceil(dt / SUBSTEP));
    const h = dt / n;
    const steer = 1 - Math.exp(-STEER * smoothstep(STEER_FROM, STEER_FULL, speed) * dt);
    // Lines don't point either way, so the grain turns the short way round to lie across the card's way.
    this.grain += wrapHalf(Math.atan2(my, mx) - this.grain) * steer;
    this.flow += (mx * Math.cos(this.grain) + my * Math.sin(this.grain)) * FLOW * dt;
    this.flow -= FLOW_PERIOD * Math.floor(this.flow / FLOW_PERIOD);
    const w = LAG_STIFF;
    for (let i = 0; i < n; i++) {
      for (const k of ['x', 'y'] as const) {
        const target = -this.way[k] * this.rush * LAG;
        this.lagV[k] += (w * w * (target - this.lag[k]) - 2 * LAG_DAMPING * w * this.lagV[k]) * h;
        this.lag[k] += this.lagV[k] * h;
      }
    }
    const going = speed > STILL || [this.lag.x, this.lag.y, this.lagV.x, this.lagV.y].some((v) => Math.abs(v) > STILL);
    if (!going) this.lag.x = this.lag.y = this.lagV.x = this.lagV.y = 0;
    return going;
  }
}
