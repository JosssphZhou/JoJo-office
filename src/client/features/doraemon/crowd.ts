// Courier among everyone else on the floor: where they all are (the dogs, the cat and the robot, the other
// people here, you, and the workers), and the step he takes each frame toward where his day has him, waiting
// for whoever's in the way, going round them if they stay, and stepping back from anyone who comes up into
// him. All on this page: his day (shared/doraemon.ts) is the same in every browser, but who's where isn't.

import type { Interactable } from '../../world/types';

export interface Spot {
  x: number;
  z: number;
  /** How near this one he comes, if not KEEP. */
  keep?: number;
}

/** How near the middle of anyone else he lets the middle of himself come (meters). */
export const KEEP = 0.75;
/**
 * How near you he comes: further than anyone else. He stops this far off to hand you a cookie, and goes
 * round you this far off. In third person a meter; in first person (your eyes are where you stand) far enough
 * that all of him, 1.36 m from feet to head, is in the picture above the hint bar once you look a little down
 * at him (about 10 degrees), not his face filling it.
 */
export const YOU_KEEP = 1;
const YOU_KEEP_FIRST = 2.4;
export const youKeep = (view: 'first' | 'third'): number => (view === 'first' ? YOU_KEEP_FIRST : YOU_KEEP);
/** How much nearer than someone's keep he still sees them as in his way, beyond their keep. */
const AHEAD = 0.35;
/** Seconds he waits for someone before going round them. */
const WAIT = 1.2;

/** The kinds of thing that walk about on their own that he keeps clear of (see ctx.usables). */
const WALKERS = new Set<string>(['dog', 'cat', 'robot']);

/** Where everyone is this frame, filling `out` (kept from frame to frame, so nothing is made per frame); you kept `keep` from. */
export function gather(
  out: Spot[],
  usables: readonly (readonly Interactable[])[],
  people: Iterable<{ matrixWorld: { elements: ArrayLike<number> }; visible: boolean }>,
  you: Spot,
  keep = YOU_KEEP,
): Spot[] {
  let n = 0;
  const put = (x: number, z: number) => {
    const s = (out[n] ??= { x: 0, z: 0 });
    s.x = x;
    s.z = z;
    n++;
  };
  for (const list of usables) for (const it of list) if (WALKERS.has(it.kind)) put(it.x, it.z);
  for (const p of people) if (p.visible) put(p.matrixWorld.elements[12], p.matrixWorld.elements[14]);
  put(you.x, you.z);
  out[n - 1].keep = keep;
  for (let i = 0; i < n - 1; i++) out[i].keep = undefined;
  out.length = n;
  return out;
}

/** Where he's got to, and whether someone's held him up. */
export interface Step {
  x: number;
  z: number;
  /** Meters walked this frame. */
  moved: number;
  /** Seconds he's been waiting for someone in his way. */
  waited: number;
}

/**
 * One frame's step from `at` toward `goal`, at most `reach` meters: he waits while someone is just ahead,
 * after WAIT seconds goes round them on whichever side he can walk, and is pushed back off anyone nearer
 * than their keep (KEEP, or YOU_KEEP for you). `walkable` says where he can stand.
 */
export function steer(at: Spot, goal: Spot, reach: number, dt: number, waited: number, others: readonly Spot[], walkable: (x: number, z: number) => boolean): Step {
  let { x, z } = at;
  const dx = goal.x - x;
  const dz = goal.z - z;
  const d = Math.hypot(dx, dz);
  let blocker: Spot | null = null;
  if (d > 1e-4 && reach > 0) {
    const ux = dx / d;
    const uz = dz / d;
    for (const o of others) {
      const keep = o.keep ?? KEEP;
      const rx = o.x - x;
      const rz = o.z - z;
      const ahead = rx * ux + rz * uz;
      // In front of him and near his way, and nearer than where he's going.
      if (ahead > 0.05 && ahead < Math.min(keep + AHEAD, d + keep) && Math.abs(rx * uz - rz * ux) < keep) {
        blocker = o;
        break;
      }
    }
    const step = Math.min(d, reach);
    if (!blocker) {
      x += ux * step;
      z += uz * step;
      waited = 0;
    } else {
      waited += dt;
      if (waited > WAIT) {
        // Round them: sideways, away from the side they're on, if he can stand there.
        const side = (blocker.x - x) * uz - (blocker.z - z) * ux > 0 ? -1 : 1;
        for (const s of [side, -side]) {
          const nx = x + (uz * s * 0.8 + ux * 0.2) * step;
          const nz = z + (-ux * s * 0.8 + uz * 0.2) * step;
          if (walkable(nx, nz) && !others.some((o) => Math.hypot(o.x - nx, o.z - nz) < (o.keep ?? KEEP) * 0.9)) {
            x = nx;
            z = nz;
            break;
          }
        }
      }
    }
  }
  // Anyone who's come up into him: he steps back off them.
  for (const o of others) {
    const rx = x - o.x;
    const rz = z - o.z;
    const r = Math.hypot(rx, rz);
    const keep = o.keep ?? KEEP;
    if (r >= keep || r < 1e-4) continue;
    const push = Math.min(keep - r, dt * 2.5);
    const nx = x + (rx / r) * push;
    const nz = z + (rz / r) * push;
    if (walkable(nx, nz)) {
      x = nx;
      z = nz;
    }
  }
  return { x, z, moved: Math.hypot(x - at.x, z - at.z), waited };
}
