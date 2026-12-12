// What the boss's figure acts out as their being away changes (see show.ts): which beat plays, where it
// goes, and what the scene shows once it's over. Plain code with no page or scene in it, so
// tests/away-beats.test.ts runs it as it is.

import { ASHTRAY, BALCONY, EXIT_DOOR, EXIT_STAIRS, FLOOR, STREET_Y } from '../../../shared/layout';
import type { AwayState } from '../../../shared/away';
import { garageEntry, garageRide } from './road';

/**
 * One piece of acting. The ones that go somewhere follow a path (see pathFor); the rest stay put.
 * - `leave-door`: turns, walks out through the front door and down the steps, and is gone.
 * - `ride-off`: walks to the bike, gets on and rides out of the garage onto the road.
 * - `ride-loop`: keeps pedaling around the existing road while away.
 * - `slip-away`: gone, with nowhere near to walk out of (the door's Ride, picked far from the bike, is `leave-door`).
 * - `to-railing`: walks from the ashtray to the railing, and stands there smoking (`lean`).
 * - `lean`: at the railing, smoking, with smoke rings going up, until they're back.
 * - `doze`: asleep where they are, slumped over the desk or nodding off on their feet, with Zzz over them.
 * - `back-door`: up the steps, in at the front door and back to where they left.
 * - `ride-back`: rides back into the garage, gets off by the bike and walks back to where they left.
 * - `stub-out`: puts the cigarette out on the railing, turns round and walks back to where they left.
 * - `wake`: a stretch, and awake.
 * - `appear`: there again, with no walk to come in by.
 * - `none`: nothing to act out: the figure is as everyone sees it.
 */
export type Beat =
  | 'leave-door'
  | 'ride-off'
  | 'ride-loop'
  | 'slip-away'
  | 'to-railing'
  | 'lean'
  | 'doze'
  | 'back-door'
  | 'ride-back'
  | 'stub-out'
  | 'wake'
  | 'appear'
  | 'none';

/** Where the boss's figure stands, as far as the beats go: by the front door, by the bike, out on the balcony, somewhere else, or not on your floor. */
export type Where = 'door' | 'bike' | 'balcony' | 'elsewhere' | 'absent';

/** Where the bike stands: against the garage's back wall, between the yellow Lambo and the lift. Its front wheel points east. */
export const BIKE_SPOT = { x: 5, z: FLOOR.minZ + 0.45 } as const;
/** In front of the exit door, inside, where E opens the way out. */
export const DOOR_SPOT = { x: FLOOR.minX + 0.9, z: EXIT_DOOR.u } as const;
/**
 * Where they stand at the balcony railing to smoke, facing out over the street (+z): on the door's side of
 * the ashtray, so it never stands between them and someone coming out, and far enough back from the
 * handrail (its inner face is 0.12 in from the edge) that the king's crown, the furthest forward of
 * anyone's head, stays behind it (tests/away-railing.test.ts).
 */
export const RAILING_SPOT = { x: ASHTRAY.x + 1.05, z: BALCONY.maxZ - 0.72 } as const;

/** A point on the ground; `y` is how far above the floor you're on (the street is below it). */
export interface Pt {
  x: number;
  y: number;
  z: number;
}

/**
 * Where the boss's figure at `p` is (y up from the floor you're on, `street` how far below it the street
 * is): by the front door only on the bottom floor (`street` is STREET_Y), and by the bike down in the garage.
 */
export function whereIs(p: Pt | null, street: number): Where {
  if (!p) return 'absent';
  const level = (y: number) => Math.abs(p.y - y) < 1.2;
  if (street === STREET_Y && level(0) && Math.hypot(p.x - DOOR_SPOT.x, p.z - DOOR_SPOT.z) < 3) return 'door';
  if (level(street) && Math.hypot(p.x - BIKE_SPOT.x, p.z - BIKE_SPOT.z) < 3.5) return 'bike';
  if (level(0) && p.x > BALCONY.minX - 0.5 && p.x < BALCONY.maxX + 0.5 && p.z > BALCONY.minZ - 0.8 && p.z < BALCONY.maxZ + 0.5) return 'balcony';
  return 'elsewhere';
}

/**
 * What plays as the boss goes from `prev` to `next`, standing `where`. `live` is a change as it happens
 * (an `away` message); otherwise it's what was already so, for someone who just came in, and only the
 * end of it shows (`settled`).
 */
export function beatFor(prev: AwayState, next: AwayState, where: Where, live: boolean): Beat {
  if (where === 'absent') return 'none';
  if (next === prev && live) return 'none';
  switch (next) {
    case 'out':
    case 'ride':
      if (!live) return 'none';
      if (where === 'bike' && next === 'ride') return 'ride-off';
      return where === 'door' ? 'leave-door' : 'slip-away';
    case 'smoke':
      return live && where === 'balcony' && prev !== 'smoke' ? 'to-railing' : 'lean';
    case 'idle':
      return 'doze';
    case 'here':
      if (!live) return 'none';
      if (prev === 'smoke') return 'stub-out';
      if (prev === 'idle') return 'wake';
      if (prev === 'ride' && where === 'bike') return 'ride-back';
      if (prev === 'out' || prev === 'ride') return where === 'door' ? 'back-door' : 'appear';
      return 'none';
  }
}

/** The beat that carries on once `beat` is over, if any: at the railing, they stay there smoking. */
export const after = (beat: Beat): Beat => (beat === 'to-railing' ? 'lean' : 'none');

/** The scene with the boss in `state`: the sign up by the front door while they're out, the bike gone while they ride. */
export function sceneFor(state: AwayState): { sign: boolean; bike: boolean } {
  return { sign: state === 'out', bike: state !== 'ride' };
}

/** What the hint bar says the boss is doing, next to their name: the dictionary's key (see i18n). */
export function statusKey(state: AwayState): 'Out' | 'Ride' | 'Smoking' | 'Away from the computer' | null {
  return state === 'out' ? 'Out' : state === 'ride' ? 'Ride' : state === 'smoke' ? 'Smoking' : state === 'idle' ? 'Away from the computer' : null;
}

// ---- The paths ----------------------------------------------------------------------------------

/** A point on a path, and whether they're on the bike there (riding) or on foot. */
export interface Step extends Pt {
  ride?: boolean;
}

/** Down the middle of the steps outside the front door. */
const STEPS_X = (EXIT_STAIRS.minX + EXIT_STAIRS.maxX) / 2;
/** The foot of the steps, down on the street. */
const STEPS_FOOT = EXIT_STAIRS.landingZ1 + (EXIT_STAIRS.steps - 1) * EXIT_STAIRS.run;

/** Out through the front door from `from`: across to the door, onto the landing, down the steps and along the sidewalk. */
export function wayOut(from: Pt): Step[] {
  const s = STREET_Y;
  return [
    from,
    { x: DOOR_SPOT.x, y: 0, z: DOOR_SPOT.z },
    { x: FLOOR.minX - 0.4, y: 0, z: EXIT_DOOR.u },
    { x: STEPS_X, y: 0, z: EXIT_DOOR.u },
    { x: STEPS_X, y: 0, z: EXIT_STAIRS.landingZ1 },
    { x: STEPS_X, y: s, z: STEPS_FOOT + 0.3 },
    { x: STEPS_X - 0.6, y: s, z: STEPS_FOOT + 2.5 },
    { x: STEPS_X - 6, y: s, z: STEPS_FOOT + 3 },
  ];
}

/** Back in by the front door, to `to`: the same way, the other way round. */
export const wayBackIn = (to: Pt): Step[] => wayOut(to).reverse();

/**
 * Off on the bike from `from`, with the garage floor `street` below yours: over to the bike, then on it
 * along the back wall, down the aisle between the cars, out across the lot and off along the street.
 */
export function rideOut(from: Pt, street: number): Step[] {
  return garageRide(from, street);
}

/** Back on the bike to `to`: along the street, in across the lot, up the aisle, round to the bike's spot, off it, and over to `to`. */
export function rideBack(to: Pt, street: number): Step[] {
  return garageEntry(to, street);
}

/** From the ashtray to the railing, and back: from `from` to the railing spot. */
export const toRailing = (from: Pt): Step[] => [from, { x: RAILING_SPOT.x, y: 0, z: RAILING_SPOT.z }];

/** The path a beat follows, from the figure at `from` (to it, coming back), or none for a beat that stays put. */
export function pathFor(beat: Beat, from: Pt, street: number): Step[] | null {
  switch (beat) {
    case 'leave-door':
      return wayOut(from);
    case 'back-door':
      return wayBackIn(from);
    case 'ride-off':
      return rideOut(from, street);
    case 'ride-back':
      return rideBack(from, street);
    case 'to-railing':
      return toRailing(from);
    case 'stub-out':
      return toRailing(from).reverse();
    default:
      return null;
  }
}

/** How far along `path` it is, in meters, all the way. */
export function pathLength(path: readonly Pt[]): number {
  let d = 0;
  for (let i = 1; i < path.length; i++) d += Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y, path[i].z - path[i - 1].z);
  return d;
}

/** Which way the segment from `a` to `b` heads (radians round y, 0 toward +z, as a Person faces). */
const headingOf = (a: Pt, b: Pt) => Math.atan2(b.x - a.x, b.z - a.z);

/**
 * Where `d` meters along `path` is, which way they face there, and whether they're on the bike. A segment
 * between walking and riding is getting on (or off): they face the way the ridden segment next to it goes,
 * and `mount` says how far through getting on they are (0 on foot … 1 on the bike).
 */
export function along(path: readonly Step[], d: number): { at: Pt; heading: number; ride: boolean; mount: number; done: boolean } {
  let left = Math.max(0, d);
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1];
    const b = path[i];
    const len = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    if (len < 1e-6) continue;
    if (left <= len) {
      const k = left / len;
      const at = { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k };
      if (!!a.ride === !!b.ride) return { at, heading: headingOf(a, b), ride: !!b.ride, mount: b.ride ? 1 : 0, done: false };
      // Getting on (the bike's on ahead, along the next segment) or off (it was behind, along the last).
      const ridden = b.ride ? (i + 1 < path.length ? headingOf(b, path[i + 1]) : headingOf(a, b)) : i >= 2 ? headingOf(path[i - 2], a) : headingOf(a, b);
      return { at, heading: ridden, ride: true, mount: b.ride ? k : 1 - k, done: false };
    }
    left -= len;
  }
  const last = path[path.length - 1];
  const prev = path.length > 1 ? path[path.length - 2] : last;
  return { at: { ...last }, heading: headingOf(prev, last), ride: !!last.ride, mount: last.ride ? 1 : 0, done: true };
}

/**
 * `path` taken up from `p`, somewhere near it, rather than from its start: a beat that takes over from
 * one still under way (back while still on the way out) goes on from where the figure is.
 */
export function startNear(path: readonly Step[], p: Pt): Step[] {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < path.length; i++) {
    const d = Math.hypot(path[i].x - p.x, path[i].y - p.y, path[i].z - p.z);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  const rest = path.slice(best + 1);
  return [{ x: p.x, y: p.y, z: p.z, ride: path[best].ride }, ...(rest.length ? rest : [path[path.length - 1]])];
}
