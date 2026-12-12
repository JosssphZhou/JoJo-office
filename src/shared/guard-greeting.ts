import { BOSS_ENTRY, LOFT, STAIRS, STAIR_ENTRY } from './boss-loft.js';

/** Half a metre before the visible tread, centred between the rail's inner edge and the wall. */
export const GUARD_POST = { x: STAIR_ENTRY.frontX - 0.5, z: (STAIR_ENTRY.minZ + STAIR_ENTRY.maxZ) / 2, rotY: -Math.PI / 2 } as const;
export const GUARD_SIDE = { x: GUARD_POST.x, z: STAIRS.minZ - 0.85 } as const;
/** The bow, in milliseconds from its start: turn, bend, hold, then rise while stepping aside. */
export const BOW = { turn: 150, bend: 200, hold: 200, rise: 250 } as const;
export const BOW_MS = BOW.turn + BOW.bend + BOW.hold + BOW.rise;
/**
 * The stair mouth, around the post on the floor. The bow starts at `reach`: at walking pace (4.6 m/s)
 * the boss covers the 3.4 m to the guard in about 0.75 s, by when the path is already clear.
 * Past `leave` the guard goes back; only past `rearm` does the next approach bow again.
 */
export const GUARD_RANGE = { reach: 4.5, leave: 5.5, rearm: 8, loft: 2 } as const;
/** Coming from the hall, on the stairs, or on the loft by their top: the guard keeps the way clear for the boss. */
export function atStairMouth(x: number, y: number, z: number, range: number = GUARD_RANGE.leave) {
  if (Math.abs(y) < 0.5 && Math.hypot(x - GUARD_POST.x, z - GUARD_POST.z) <= range) return true;
  if (x >= STAIRS.fromX - 0.1 && x <= STAIRS.toX + 0.1 && z >= STAIRS.minZ - 0.1 && z <= STAIRS.maxZ + 0.1) return true;
  return y > LOFT.y - 0.5 && Math.hypot(x - BOSS_ENTRY.x, z - BOSS_ENTRY.z) <= GUARD_RANGE.loft;
}
export const GUARD_HALF_WIDTH = 0.46;
/** Folded arms and a bowed head extend farther forward than the feet. */
export const GUARD_HALF_DEPTH = 0.8;
export interface GuardGreeting {
  sequence: number;
  since: number;
  yielding: boolean;
  /** Only a fresh approach from the hall gets the bow; the boss coming down or back is just let by. */
  bow: boolean;
  facing: number;
  target?: { x: number; z: number };
}
export type GuardGreetingMsg = { t: 'guard.greeting'; floor: string; state: GuardGreeting; now: number } | { t: 'guard.pass'; pass: boolean };
declare module './protocol/floors.js' {
  interface FloorView { guardGreeting?: GuardGreeting & { now: number } }
}
