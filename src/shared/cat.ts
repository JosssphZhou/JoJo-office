// The office cat, 卡皮. Every floor has one. Like the dog, the server decides what it does (see
// server/cat.ts) and sends one CatState per leg of its day, and every browser works out from that where
// the cat is at any moment. Unlike the dog it climbs: most of its day it's asleep up on a desk beside
// someone's keyboard, a windowsill, the couch or the coffee table, and a leg that ends on one (or starts
// from one) has a jump in it.

import type { PetFeeling } from './petmood.js';

/** What the cat does once it gets where it's going. */
export type CatAct = 'sleep' | 'sit' | 'groom' | 'stretch' | 'purr' | 'sniff';

export interface CatState {
  name: string;
  /** This leg: from where it was when the leg began, on through each point in turn. Never empty. */
  path: [number, number][];
  /** Meters per second along the path (the jump has its own time, JUMP_S). */
  speed: number;
  /** How long ago the leg began, in ms, as of when the server sent it. */
  elapsed: number;
  act: CatAct;
  /** Which way it faces once it's there (rotation around y; 0 looks down +z). */
  face?: number;
  /** How high the surface it starts this leg on is: 0 is the floor. */
  fromY: number;
  /** How high the surface it ends the leg on is. Higher than `fromY`: the last step is a jump up; lower: the first is a jump down. */
  toY: number;
  /** Asleep by this worker's keyboard. */
  workerId?: string;
  /** Purring: who just petted it. */
  petBy?: string;
  /** How the office's JEV says it feels, while it has said (see server/petmood/). */
  feeling?: PetFeeling;
}

export const CAT_NAME = '卡皮';

/** How long a jump up onto something, or down off it, takes. */
export const JUMP_S = 0.6;

export interface CatPose {
  x: number;
  y: number;
  z: number;
  /** Which way it's facing (rotation around y). */
  heading: number;
  /** Walking, on the floor or along a surface. */
  walking: boolean;
  /** In the air: how far through the jump it is (0 to 1) and whether it's going up. */
  jump: { k: number; up: boolean } | null;
}

interface Step {
  from: [number, number];
  to: [number, number];
  len: number;
  seconds: number;
  jump: 'up' | 'down' | null;
}

/** The leg cut into steps: the walking ones at `speed`, and the jump (up as the last, down as the first) in JUMP_S. */
function steps(s: Pick<CatState, 'path' | 'speed' | 'fromY' | 'toY'>): Step[] {
  const out: Step[] = [];
  const p = s.path;
  for (let i = 1; i < p.length; i++) {
    const len = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
    out.push({ from: p[i - 1], to: p[i], len, seconds: s.speed > 0 ? len / s.speed : 0, jump: null });
  }
  if (s.toY > s.fromY && out.length) Object.assign(out[out.length - 1], { jump: 'up', seconds: JUMP_S });
  else if (s.toY < s.fromY && out.length) Object.assign(out[0], { jump: 'down', seconds: JUMP_S });
  return out;
}

/** Seconds from the start of the leg until it arrives. */
export function catLegSeconds(s: Pick<CatState, 'path' | 'speed' | 'fromY' | 'toY'>): number {
  return steps(s).reduce((n, st) => n + st.seconds, 0);
}

/** Where the cat is `t` seconds into its leg, how high, and which way it faces. */
export function catAt(s: Pick<CatState, 'path' | 'speed' | 'face' | 'fromY' | 'toY'>, t: number): CatPose {
  const list = steps(s);
  let left = Math.max(0, t);
  let heading = s.face ?? 0;
  for (const st of list) {
    const dx = st.to[0] - st.from[0];
    const dz = st.to[1] - st.from[1];
    if (st.len > 1e-6) heading = Math.atan2(dx, dz);
    if (left < st.seconds) {
      const k = st.seconds > 0 ? left / st.seconds : 1;
      const x = st.from[0] + dx * k;
      const z = st.from[1] + dz * k;
      if (st.jump === 'up') {
        // Leaps off its back legs and lands: up quickly, a little arc over the top.
        const y = s.fromY + (s.toY - s.fromY) * (1 - (1 - k) * (1 - k)) + 0.16 * Math.sin(Math.PI * k);
        return { x, y, z, heading, walking: false, jump: { k, up: true } };
      }
      if (st.jump === 'down') {
        const y = s.fromY + (s.toY - s.fromY) * k * k + 0.12 * Math.sin(Math.PI * k);
        return { x, y, z, heading, walking: false, jump: { k, up: false } };
      }
      // Before the jump up it's on the surface it started on; after the jump down, on the one it's heading for.
      const lastJumpUp = s.toY > s.fromY;
      return { x, y: lastJumpUp ? s.fromY : s.toY, z, heading, walking: true, jump: null };
    }
    left -= st.seconds;
  }
  const last = s.path[s.path.length - 1];
  return { x: last[0], y: s.toY, z: last[1], heading: s.face ?? heading, walking: false, jump: null };
}
