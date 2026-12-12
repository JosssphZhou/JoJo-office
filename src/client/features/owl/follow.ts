// Where the owl keeps to while it flies by whoever called it (call.ts flies it there), and whether it's
// drawn: a little behind them and off to their left, up by their head, clear of their crown and the name
// tag over it. With a wall on that side it goes over to their right; in a doorway or a narrow passage
// it comes in closer. It never goes through a wall to keep up: held to its
// side of one, it slides along it. Too near their head, or right in your face in first person, it fades
// out until it's clear again.
import * as THREE from 'three';
import { clipCamera } from '../../player/camera-collision';
import type { Collider } from '../../world/types';
import type { Where } from './call';

/** The spot by the caller: out to their left, back, and up from their feet (m, at the person's own size). */
export const SPOT = { side: 0.85, back: 0.75, up: 1.7 };
/** Where its line to the caller starts: their head (m up from their feet, at their size). */
const HEAD = 1.35;
/** How far it keeps off a wall it's held back by (m), past the camera's own margin, so its wings clear it. */
const WALL_GAP = 0.25;
/** It keeps this far out from their head (m, across), within this much above or below it: round them, not through them. */
const KEEP_OUT = { across: 0.65, up: 0.7 };
/** Nearer their head than this (m), it's in them: not drawn. */
const TOO_NEAR = 0.45;
/** A side with less than this share of its room clear is walled: it goes to the other. Back to the left once that's this clear. */
const ROOM = 0.8;
const BACK_LEFT = 0.97;
/** In first person: nearer than this (m) and within this angle (rad) of where you look, it's in your way. */
const IN_VIEW = { near: 3, angle: 0.95 };
/** How fast it fades in and out (1/s). */
const FADE = 8;

/** Their left (1) or their right (-1). */
type Side = 1 | -1;

const head = new THREE.Vector3();
const probe = new THREE.Vector3();
const fwd = new THREE.Vector3();

/** The caller's head, from their feet `at` and size `s`. */
function headOf(at: THREE.Vector3, s: number): THREE.Vector3 {
  return head.set(at.x, at.y + HEAD * s, at.z);
}

/** Pulls `p` in toward `h` until the line between them clears every wall, and a little more; how far it had to move it. */
function hold(h: THREE.Vector3, p: THREE.Vector3, colliders: readonly Collider[]): number {
  const full = p.distanceTo(h);
  clipCamera(h, p, colliders);
  const left = p.distanceTo(h);
  if (left >= full - 1e-3) return 0;
  if (left > 1e-3) p.lerp(h, Math.min(1, WALL_GAP / left));
  return full - p.distanceTo(h);
}

/** The owl's place by one caller: which side of them it keeps to, so it doesn't flit from side to side. */
export class Follow {
  private side: Side = 1;

  constructor(private colliders: () => readonly Collider[]) {}

  /**
   * The spot by someone standing at `feet`, facing `yaw`, of size `s`: on their left with room there, on
   * their right while the left is walled, and on whichever side has more room with both walled. It goes
   * over only for a clear difference, so it doesn't flit from side to side in a doorway.
   */
  spot(feet: THREE.Vector3, yaw: number, s: number): Where {
    const h = headOf(feet, s).clone();
    const at = (side: Side) => {
      const out = side * SPOT.side;
      const back = SPOT.back;
      const p = new THREE.Vector3(feet.x + (Math.cos(yaw) * out - Math.sin(yaw) * back) * s, feet.y + SPOT.up * s, feet.z + (-Math.sin(yaw) * out - Math.cos(yaw) * back) * s);
      const full = p.distanceTo(h);
      const room = (full - hold(h, p, this.colliders())) / full;
      return { p, room };
    };
    const left = at(1);
    if (left.room >= (this.side === 1 ? ROOM : BACK_LEFT)) {
      this.side = 1;
      return { at: left.p, yaw };
    }
    const right = at(-1);
    const [here, there] = this.side === 1 ? [left, right] : [right, left];
    if (there.room > here.room + 0.15) this.side = this.side === 1 ? -1 : 1;
    return { at: (this.side === 1 ? left : right).p, yaw };
  }

  /**
   * Holds the owl at `p` out of its caller's head, so it flies round them when they turn, and on their
   * side of any wall (see hold); whether it had to.
   */
  clear(p: THREE.Vector3, feet: THREE.Vector3, s: number): boolean {
    const h = headOf(feet, s);
    const dx = p.x - h.x;
    const dz = p.z - h.z;
    const across = Math.hypot(dx, dz);
    const out = KEEP_OUT.across * s;
    let moved = false;
    if (across < out && Math.abs(p.y - h.y) < KEEP_OUT.up * s) {
      // Straight over their head: out behind them would do as well as anywhere.
      const k = across > 1e-4 ? out / across : 0;
      if (k) p.set(h.x + dx * k, p.y, h.z + dz * k);
      else p.set(h.x, p.y, h.z - out);
      moved = true;
    }
    return hold(h, p, this.colliders()) > 0 || moved;
  }

  /**
   * How visible the owl at `owl` should be now, eased from `was` over `dt` seconds: 0 too near the caller's
   * head or still in a wall's way from it, or, with `eye` (you're the caller, in first person, looking
   * along `look`), where it would hang in front of you.
   */
  fade(was: number, dt: number, owl: THREE.Vector3, feet: THREE.Vector3, s: number, eye?: { at: THREE.Vector3; look: THREE.Vector3 }): number {
    const h = headOf(feet, s);
    const d = owl.distanceTo(h);
    probe.copy(owl);
    clipCamera(h, probe, this.colliders());
    let want = d < TOO_NEAR * s || probe.distanceTo(h) < d - 0.15 ? 0 : 1;
    if (eye && want) {
      fwd.copy(owl).sub(eye.at);
      // In front of your eyes it's gone at once: even a frame of it there is in your way.
      if (fwd.length() < IN_VIEW.near && fwd.angleTo(eye.look) < IN_VIEW.angle) return 0;
    }
    return was + (want - was) * (1 - Math.exp(-FADE * dt));
  }
}
