// Where Courier is on a floor and what he is doing at any moment. There is no server state for him: his
// day is worked out from the clock and the floor's id, the same in every browser, so everyone on a floor
// sees him in the same place doing the same thing. Off unless AGENT_OFFICE_DORAEMON is set (see features.ts).
//
// His day is a loop of legs. Each leg he walks the floor's walking grid (nav.ts) to one of a few spots,
// on his patch beside the long table or out along the main aisle, and does one thing there: stands and
// looks about, sits down to a cookie, pulls a gadget out of his pocket and holds it up, or puts on his
// flight kit and flies (a loop over the aisle, or up to the loft's glass to look in). What he does on
// top of that for you alone (turning to wave at you, making way for the dogs) is the page's: see
// client/features/doraemon/.

import { AISLES } from './flow.js';
import { ELEVATOR_FRONT, LOFT } from './layout.js';
import { pathLength, type NavGrid, type Pt } from './nav.js';

/**
 * His patch of floor (see docs/office-flow.md): a strip between the long table's east end and the main
 * aisle, clear of a full floor's three tables and their chairs (`inTableWay`), and with his body off every
 * aisle the floor keeps clear (AISLES in shared/flow.ts). He sits down to eat only here. The lobby's
 * overview and a project floor's (which takes this patch into its frame, see features/overview/framing.ts)
 * both have him in the picture.
 */
export const DORAEMON_AREA = { minX: 4.6, maxX: 5.5, minZ: -0.6, maxZ: 7.6 } as const;

/** What he does once he gets to a spot. */
export type DoraemonAct = 'stand' | 'eat' | 'gadget' | 'fly';
/** What he is doing now: one of those, or on his way. */
export type DoraemonDoing = DoraemonAct | 'walk';
/** What he pulls out of his pocket and holds up. */
export type DoraemonGadget = 'copter' | 'door' | 'light';
/** Where the flight kit takes him: a loop over the aisle, or up to the loft's glass to look in at the boss's office. */
export type DoraemonFlight = 'loop' | 'peek';

export interface DoraemonPose {
  x: number;
  /** Feet above the floor: 0 but in flight. */
  y: number;
  z: number;
  /** Which way he faces: 0 is +z, as everything in the office. */
  heading: number;
  doing: DoraemonDoing;
  /** Seconds since he started doing it. */
  for: number;
  /** What he does at the spot he's at or on his way to. */
  act: DoraemonAct;
  gadget: DoraemonGadget;
  flight: DoraemonFlight;
  /** Where the act is done (the end of the way there), which way he settles facing, and when it starts (Date.now() seconds): one leg's act, told apart from every other. */
  spot: Pt;
  settle: number;
  at: number;
}

/** Meters a second on his short legs. */
export const WALK_SPEED = 0.5;

/** A spot he goes to, and what he may do there. */
interface Spot {
  at: Pt;
  acts: readonly DoraemonAct[];
  flight?: DoraemonFlight;
}

const MAIN = AISLES.find((a) => a.name === 'main aisle')!.box;
/** Down the main aisle, west of the loft's glass with room to fly. */
const AISLE_X = Math.min((MAIN.minX + MAIN.maxX) / 2, LOFT.minX - 1.3);
const HOME_X = (DORAEMON_AREA.minX + DORAEMON_AREA.maxX) / 2;
/** The way down to the stairs runs south from the main aisle's end, under the loft's west glass: he keeps off it. */
const STAIRS_WAY = AISLES.find((a) => a.name === 'down to the stairs')!.box;

/** The spots: three on his patch, two down the main aisle, and one between his patch and the way down to the stairs, below the loft's glass (never on that way, nor at the table). */
export const DORAEMON_SPOTS: readonly Spot[] = [
  { at: [HOME_X, DORAEMON_AREA.minZ + 0.5], acts: ['stand', 'eat', 'gadget'] },
  { at: [HOME_X, (DORAEMON_AREA.minZ + DORAEMON_AREA.maxZ) / 2], acts: ['stand', 'eat', 'gadget'] },
  { at: [HOME_X, DORAEMON_AREA.maxZ - 0.6], acts: ['stand', 'eat', 'gadget'] },
  { at: [AISLE_X, ELEVATOR_FRONT + 3.5], acts: ['stand', 'gadget'] },
  { at: [AISLE_X, -2.5], acts: ['stand', 'gadget', 'fly'], flight: 'loop' },
  { at: [(DORAEMON_AREA.maxX + STAIRS_WAY.minX) / 2, LOFT.minZ + 2], acts: ['stand', 'fly'], flight: 'peek' },
];

/** The order his acts come round in, a leg each: something to see in every one, and a flight twice a loop. */
const ROUND: readonly DoraemonAct[] = ['stand', 'eat', 'gadget', 'stand', 'fly', 'gadget', 'eat', 'stand', 'gadget', 'fly', 'stand', 'gadget'];
const GADGETS: readonly DoraemonGadget[] = ['copter', 'door', 'light'];

/** Seconds each act lasts once he's there. */
export const ACT_SECONDS: Record<DoraemonAct, number> = { stand: 8, eat: 14, gadget: 8, fly: 14 };

// ---- Flying -----------------------------------------------------------------------------------------

/** The flight kit's timings: putting it on, going up, and at the end coming down and taking it off (seconds). */
export const FLIGHT = { on: 1.2, rise: 1.5, down: 1.5, off: 1.1 } as const;
/** How high the loop goes (feet), and its radius. */
const LOOP_Y = 2;
const LOOP_R = 1.1;
/** Where he hovers to look in at the loft: just outside its west glass, his eyes over its floor. */
const PEEK = { x: LOFT.minX - 0.75, y: LOFT.y - 0.35, dz: 1 } as const;

const ease = (k: number) => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k));

/** Where the flight from `from` takes him `t` seconds in (of ACT_SECONDS.fly): feet, and which way he faces. */
export function flightAt(kind: DoraemonFlight, from: Pt, heading: number, t: number): { x: number; y: number; z: number; heading: number } {
  const T = ACT_SECONDS.fly;
  const air0 = FLIGHT.on + FLIGHT.rise;
  const air1 = T - FLIGHT.off - FLIGHT.down;
  // Up and down at the spot itself.
  const lift = t < air0 ? ease((t - FLIGHT.on) / FLIGHT.rise) : t > air1 ? 1 - ease((t - air1) / FLIGHT.down) : 1;
  if (kind === 'loop') {
    // A circle west of the spot, from the spot and back to it, once round while he's up.
    const k = ease((t - air0) / (air1 - air0));
    const a = k * Math.PI * 2;
    const x = from[0] - LOOP_R + Math.cos(a) * LOOP_R;
    const z = from[1] - Math.sin(a) * LOOP_R;
    const face = k > 0 && k < 1 ? Math.atan2(Math.sin(a) * -LOOP_R, -Math.cos(a) * LOOP_R) : heading;
    return { x, y: lift * LOOP_Y + (k > 0 && k < 1 ? Math.sin(a * 2) * 0.12 : 0), z, heading: face };
  }
  // Over to the glass, a look in, and back: the glide takes a third of the time up each way.
  const span = air1 - air0;
  const go = ease((t - air0) / (span * 0.3));
  const back = ease((t - air0 - span * 0.7) / (span * 0.3));
  const k = go - back;
  const at = { x: PEEK.x, z: from[1] + PEEK.dz };
  const y = lift * LOOP_Y + k * (PEEK.y - LOOP_Y);
  const facing = go < 1 ? Math.atan2(at.x - from[0], at.z - from[1]) : back > 0 ? Math.atan2(from[0] - at.x, from[1] - at.z) : Math.PI / 2;
  return { x: from[0] + (at.x - from[0]) * k, y: lift > 0 ? y + Math.sin(t * 2.4) * 0.05 * lift : 0, z: from[1] + (at.z - from[1]) * k, heading: lift > 0 ? facing : heading };
}

// ---- His day ----------------------------------------------------------------------------------------

/** A number from 0 to 1 that only depends on its seeds (mulberry32 on a mix of them). */
function rand(...seeds: number[]): number {
  let h = 0x9e3779b9;
  for (const s of seeds) h = Math.imul(h ^ (s | 0), 0x85ebca6b) ^ (h >>> 13);
  let t = (h += 0x6d2b79f5);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** A number for a floor's id, so each floor's Courier keeps a day of his own. */
export function floorSeed(floor: string): number {
  let h = 2166136261;
  for (let i = 0; i < floor.length; i++) h = Math.imul(h ^ floor.charCodeAt(i), 16777619);
  return h | 0;
}

/** One leg of his loop: the way to a spot, and what he does there. */
export interface Leg {
  way: Pt[];
  /** Seconds walking, then seconds at the spot. */
  walk: number;
  stay: number;
  act: DoraemonAct;
  heading: number;
  gadget: DoraemonGadget;
  flight: DoraemonFlight;
  /** Seconds into the loop it starts. */
  start: number;
}

/** His loop on a floor with this seed and walking grid: a leg for each of ROUND, and how long it takes. */
export interface Day {
  legs: Leg[];
  length: number;
}

const DAYS = new WeakMap<NavGrid, Map<number, Day>>();

/** His loop, worked out once for each floor shape (its walking grid) and seed. */
export function doraemonDay(seed: number, nav: NavGrid): Day {
  let bySeed = DAYS.get(nav);
  if (!bySeed) DAYS.set(nav, (bySeed = new Map()));
  let day = bySeed.get(seed);
  if (day) return day;
  const turn = Math.floor(rand(seed, 0) * ROUND.length);
  const spots: number[] = [];
  // Of the spots that suit the act, the one he's been longest away from (never: first), so he gets round them all.
  const away = (n: number) => spots.length - spots.lastIndexOf(n) + (spots.includes(n) ? 0 : 99);
  const picks = ROUND.map((_, i) => {
    const act = ROUND[(i + turn) % ROUND.length];
    const fits = DORAEMON_SPOTS.map((s, n) => n).filter((n) => DORAEMON_SPOTS[n].acts.includes(act) && n !== spots[i - 1]);
    const spot = fits.reduce((a, b) => (away(b) + rand(seed, i, b) > away(a) + rand(seed, i, a) ? b : a));
    spots.push(spot);
    return { act, spot };
  });
  const legs: Leg[] = [];
  let start = 0;
  for (const [i, { act, spot }] of picks.entries()) {
    const from = DORAEMON_SPOTS[spots[(i + spots.length - 1) % spots.length]].at;
    const to = DORAEMON_SPOTS[spot];
    const way = nav.route(from, to.at);
    const walk = pathLength(way) / WALK_SPEED;
    // He settles facing south, give or take: toward the balcony, and the overview's camera.
    const heading = (rand(seed, i, 2) - 0.5) * (act === 'stand' ? 2.6 : 1.4);
    const gadget = GADGETS[Math.floor(rand(seed, i, 3) * GADGETS.length)];
    const leg: Leg = { way, walk, stay: ACT_SECONDS[act], act, heading, gadget, flight: to.flight ?? 'loop', start };
    legs.push(leg);
    start += leg.walk + leg.stay;
  }
  day = { legs, length: start };
  bySeed.set(seed, day);
  return day;
}

/** The point `d` meters along `way`, and the way it heads there. */
function along(way: Pt[], d: number): { x: number; z: number; heading: number } {
  for (let i = 1; i < way.length; i++) {
    const [ax, az] = way[i - 1];
    const [bx, bz] = way[i];
    const len = Math.hypot(bx - ax, bz - az);
    if (d <= len || i === way.length - 1) {
      const k = len ? Math.min(1, d / len) : 1;
      return { x: ax + (bx - ax) * k, z: az + (bz - az) * k, heading: Math.atan2(bx - ax, bz - az) };
    }
    d -= len;
  }
  return { x: way[0][0], z: way[0][1], heading: 0 };
}

/** Where he is and what he is doing at `ms` (a Date.now()) on the floor with this seed and walking grid. */
export function doraemonAt(seed: number, ms: number, nav: NavGrid): DoraemonPose {
  const day = doraemonDay(seed, nav);
  const t = (((ms / 1000) % day.length) + day.length) % day.length;
  let lo = 0;
  let hi = day.legs.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (day.legs[mid].start <= t) lo = mid;
    else hi = mid - 1;
  }
  const leg = day.legs[lo];
  const into = t - leg.start;
  const end = leg.way[leg.way.length - 1];
  const what = { act: leg.act, gadget: leg.gadget, flight: leg.flight, spot: end, settle: leg.heading, at: ms / 1000 - into + leg.walk };
  if (into < leg.walk) return { ...along(leg.way, into * WALK_SPEED), y: 0, doing: 'walk', for: into, ...what };
  const stay = into - leg.walk;
  if (leg.act === 'fly') return { ...flightAt(leg.flight, end, leg.heading, stay), doing: 'fly', for: stay, ...what };
  return { x: end[0], y: 0, z: end[1], heading: leg.heading, doing: leg.act, for: stay, ...what };
}
