// Where the owl is at each moment of an errand, on the floor you're on. Pure (three's math only), so
// the tests can fly it: index.ts asks `pose(plan, seconds)` each frame and puts the model there.
//
// Every page draws the one owl on its own floor. It lives in the loft; an errand on your floor it
// flies there and back (out the loft's door, over the desks), and one on another floor it flies out
// through the balcony door and comes back the same way. A delivery with letters for several desks
// splits off smaller owls for the rest, each to its own desk, or out of the building. A letter the
// boss posted it fetches from the dispatcher machine's letter slot and carries home.
import * as THREE from 'three';
import { ANY_FLOOR, type OwlErrand, type OwlStop, type OwlTrip } from '../../../shared/protocol/owl';

/** Where the owl stands: its feet, and the way it faces (rotation about y; at 0 it faces +z). */
export interface Spot {
  at: THREE.Vector3;
  yaw: number;
  /** Where a delivery's letter is put down, by a spot on a desk. */
  letter?: { at: THREE.Vector3; yaw: number };
}

/** What the floor you're on gives the flight: where home is, the way out of the loft and of the building, the desks, the PR board. */
export interface Places {
  home: Spot;
  /** From just outside home to just outside the loft's door. */
  loftDoor: THREE.Vector3[];
  /** From outside the loft's door to out of sight, through the balcony door. */
  away: THREE.Vector3[];
  /** Where on a desk the owl lands for an errand there (null: that desk isn't drawn here). */
  desk(stop: OwlStop, errand: OwlErrand, helper: number): Spot | null;
  /** The middle of the circle over the PR board, and its radius. */
  board: { at: THREE.Vector3; radius: number };
  /** Where it lands to take a posted letter: on the dispatcher machine's letter box, facing its slot. */
  mailbox: Spot;
}

/** The seconds each part of an errand takes: off home, out, back, and settling in. What's left of the trip is spent there. */
export const PHASES = { takeoff: 0.8, out: 4.0, back: 4.2, settle: 1.2 } as const;
/** Into a delivery's stay, when the letter is put down (s). */
export const DROP_AT = 0.7;
/** Each smaller owl leaves this much after the one before it (s). */
const STAGGER = 0.3;
/** The most smaller owls drawn for one delivery. */
export const MAX_HELPERS = 4;

export type Stay = { kind: 'desk'; spot: Spot } | { kind: 'circle' } | { kind: 'away' };

/** One owl's flight: its path out and back, where it stays, and when. */
export interface Flight {
  errand: OwlErrand;
  /** 1 for the owl itself, smaller for the ones it sends with the other letters. */
  scale: number;
  delay: number;
  out: THREE.CatmullRomCurve3;
  back: THREE.CatmullRomCurve3;
  stay: Stay;
  stayFor: number;
  /** Whether it carries a letter out (and puts it down on the desk). */
  letter: boolean;
  /** Whether it takes a letter where it stays and carries it home (a posted one, from the letter slot). */
  pickup: boolean;
  /** The worker whose desk it's at (a delivery's letter is left there). */
  workerId?: string;
}

/** Everything that flies for one errand, as the floor you're on sees it. */
export interface Plan {
  tripId: number;
  ms: number;
  flights: Flight[];
}

/** The owl's pose at one moment: where, which way, how far its wings are open and whether they beat. */
export interface Pose {
  visible: boolean;
  at: THREE.Vector3;
  yaw: number;
  /** 0 folded … 1 spread. */
  spread: number;
  flapping: boolean;
  lean: number;
  letter: boolean;
  /** A delivery's letter is down on the desk. */
  dropped: boolean;
  /** At a desk, the owl looks down at the screen or the letter; elsewhere it looks ahead. */
  atDesk: boolean;
}

const curve = (pts: THREE.Vector3[]) => new THREE.CatmullRomCurve3(pts, false, 'centripetal');
const smooth = (k: number) => k * k * (3 - 2 * k);

/** The points from home, up and out of the loft's door. */
function outOfLoft(p: Places): THREE.Vector3[] {
  const h = p.home.at;
  return [h.clone(), h.clone().add(new THREE.Vector3(0, 0.45, 0)), ...p.loftDoor.map((v) => v.clone())];
}

/** From outside the loft's door down to a spot on a desk, coming in over it from behind and above. */
function toSpot(from: THREE.Vector3, s: Spot): THREE.Vector3[] {
  const back = new THREE.Vector3(-Math.sin(s.yaw), 0, -Math.cos(s.yaw));
  const over = s.at.clone().addScaledVector(back, 0.9).add(new THREE.Vector3(0, 1.1, 0));
  const mid = from.clone().lerp(over, 0.5).setY(Math.max(from.y, over.y) + 0.4);
  return [mid, over, s.at.clone().add(new THREE.Vector3(0, 0.15, 0)), s.at.clone()];
}

/** A point on the circle over the PR board. */
function onCircle(p: Places, a: number): THREE.Vector3 {
  return p.board.at.clone().add(new THREE.Vector3(Math.cos(a) * p.board.radius, Math.sin(a * 2) * 0.12, Math.sin(a) * p.board.radius));
}

/** Where `stop` takes an owl, seen from the floor `floor` you're on. */
function stayFor(p: Places, errand: OwlErrand, stop: OwlStop, floor: string | null, helper: number): Stay {
  if (errand === 'merge') return stop.floor === ANY_FLOOR || stop.floor === floor ? { kind: 'circle' } : { kind: 'away' };
  if (errand === 'collect') return stop.floor === ANY_FLOOR || stop.floor === floor ? { kind: 'desk', spot: p.mailbox } : { kind: 'away' };
  if (stop.floor !== floor) return { kind: 'away' };
  const spot = p.desk(stop, errand, helper);
  return spot ? { kind: 'desk', spot } : { kind: 'away' };
}

function flight(p: Places, trip: OwlTrip, stop: OwlStop, stay: Stay, scale: number, delay: number): Flight {
  const leave = outOfLoft(p);
  const door = leave[leave.length - 1];
  let there: THREE.Vector3[];
  if (stay.kind === 'desk') there = toSpot(door, stay.spot);
  else if (stay.kind === 'circle') there = [door.clone().lerp(onCircle(p, 0), 0.5).setY(p.board.at.y + 0.6), onCircle(p, 0)];
  else there = p.away.map((v) => v.clone());
  const outPts = [...leave, ...there];
  const backPts = [...outPts].reverse();
  // Back from the circle it leaves where it came in: the stay is one whole turn round.
  const stayFor = trip.ms / 1000 - PHASES.takeoff - PHASES.out - PHASES.back - PHASES.settle - delay;
  return { errand: trip.errand, scale, delay, out: curve(outPts), back: curve(backPts), stay, stayFor: Math.max(0.5, stayFor), letter: trip.errand === 'deliver', pickup: trip.errand === 'collect', workerId: stop.workerId };
}

/** The flights of `trip` as the floor `floor` sees them: the owl with the first letter for this floor (else the first), the smaller owls with the rest. */
export function planTrip(trip: OwlTrip, floor: string | null, places: Places): Plan {
  const stops = [...trip.stops];
  const here = stops.findIndex((s) => s.floor === floor || ((trip.errand === 'merge' || trip.errand === 'collect') && s.floor === ANY_FLOOR));
  if (here > 0) stops.unshift(...stops.splice(here, 1));
  const flights = stops.slice(0, 1 + MAX_HELPERS).map((stop, i) => flight(places, trip, stop, stayFor(places, trip.errand, stop, floor, i), i === 0 ? 1 : 0.62, i * STAGGER));
  return { tripId: trip.id, ms: trip.ms, flights };
}

/** The yaw that faces along `dir`. */
const yawOf = (dir: THREE.Vector3) => Math.atan2(dir.x, dir.z);

/** Where one owl of `plan` is `t` seconds into the errand; `home` is where it rests (helpers vanish there). */
export function pose(f: Flight, home: Spot, t: number, places: Places): Pose {
  const base: Pose = { visible: true, at: home.at.clone(), yaw: home.yaw, spread: 0, flapping: false, lean: 0, letter: f.letter, dropped: false, atDesk: false };
  const helper = f.scale < 1;
  const s = t - f.delay;
  const outEnd = PHASES.takeoff + PHASES.out;
  const stayEnd = outEnd + f.stayFor;
  const backEnd = stayEnd + PHASES.back;
  if (s < 0) return { ...base, visible: !helper };
  if (s < PHASES.takeoff) {
    // Wings open, a little crouch and hop.
    const k = s / PHASES.takeoff;
    return { ...base, visible: !helper || k > 0.5, spread: smooth(k), flapping: k > 0.4, at: home.at.clone().add(new THREE.Vector3(0, Math.sin(k * Math.PI) * 0.08, 0)) };
  }
  if (s < outEnd) return along(f.out, (s - PHASES.takeoff) / PHASES.out, { ...base }, f.stay.kind === 'away');
  if (s < stayEnd) {
    const k = s - outEnd;
    const dropped = f.letter && k >= DROP_AT;
    /** A posted letter is in its beak from the moment it bows to the slot. */
    const taken = f.pickup && k >= DROP_AT;
    if (f.stay.kind === 'away') return { ...base, visible: false, dropped, letter: taken };
    if (f.stay.kind === 'circle') {
      const a = (k / f.stayFor) * Math.PI * 2;
      const at = onCircle(places, a);
      const ahead = onCircle(places, a + 0.05).sub(at);
      return { ...base, at, yaw: yawOf(ahead), spread: 1, flapping: Math.sin(k * 2.2) > -0.2, lean: 0.35, letter: false };
    }
    // On the desk: it lands, folds its wings, and looks down at the screen or the letter it put down.
    const landing = Math.min(1, k / 0.45);
    // It bows to put the letter down or take one out of the slot; looking over a returned task, it leans in to the screen.
    const bow = f.letter || f.pickup ? Math.max(0, Math.sin(((k - DROP_AT + 0.4) / 0.7) * Math.PI)) * ((k > DROP_AT - 0.4 && k < DROP_AT + 0.3) ? 0.75 : 0) : 0.28 + Math.max(0, Math.sin(k * 1.3)) * 0.12;
    return { ...base, at: f.stay.spot.at.clone(), yaw: f.stay.spot.yaw, spread: 1 - smooth(landing), flapping: false, lean: bow, letter: (f.letter && !dropped) || taken, dropped, atDesk: true };
  }
  if (s < backEnd) {
    const p = along(f.back, (s - stayEnd) / PHASES.back, { ...base, letter: f.pickup, dropped: f.letter }, f.stay.kind === 'away', true);
    if (helper && (s - stayEnd) / PHASES.back > 0.85) p.visible = false;
    return p;
  }
  // Back home: wings folding, settling in, a fetched letter still in its beak until it has. The smaller owls are gone.
  const k = Math.min(1, (s - backEnd) / PHASES.settle);
  return { ...base, visible: !helper, letter: f.pickup && k < 1, dropped: f.letter, spread: 1 - smooth(k) };
}

/** On `c` at `k` (0..1), eased in and out, facing the way it flies; out of sight past the balcony door when it's going away. */
function along(c: THREE.CatmullRomCurve3, k: number, base: Pose, away: boolean, coming = false): Pose {
  const e = smooth(Math.min(1, Math.max(0, k)));
  const at = c.getPointAt(e);
  const ahead = c.getTangentAt(Math.min(0.999, Math.max(0.001, e)));
  // Out of the building it's out of sight: the last stretch going out, the first coming back.
  const gone = away && (coming ? e < 0.12 : e > 0.88);
  const landing = coming ? e > 0.9 : false;
  return { ...base, visible: base.visible && !gone, at, yaw: yawOf(new THREE.Vector3(ahead.x, 0, ahead.z)), spread: 1, flapping: !landing && (ahead.y > -0.25 || e < 0.15), lean: 0.5 };
}
