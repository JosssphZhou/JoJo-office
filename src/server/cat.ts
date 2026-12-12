import { LOUNGE } from '../shared/lounge.js';
import { DESK_BY_ID, DESK_SIZE, FLOOR, WINDOWS, builtDesks, wingLevel } from '../shared/layout.js';
import { seatsOf, tableOf, type FloorShape } from '../shared/long-table.js';
import { CAT_NAME, catAt, catLegSeconds, type CatAct, type CatState } from '../shared/cat.js';
import { deskPoint, nearestWalkable, route, walkable, type Pt } from '../shared/nav.js';
import { OVERVIEW_SPOTS, inArea, type Area } from '../shared/pets.js';
import type { PeerInfo, WorkerInfo } from '../shared/protocol.js';
import type { CatOrderAct, PetFeeling } from '../shared/petmood.js';
import { lapPoints, type PetOrder } from './petmood/order.js';

// ---- Its day ------------------------------------------------------------------------------------

const WALK = 0.95;
/** How long a pat lasts, purring and all. */
const PET_MS = 6500;
/** How far from a window the cat takes its run-up, and how far out from a desk's end. */
const RUN_UP = 0.95;

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T>(xs: readonly T[]): T => xs[Math.floor(Math.random() * xs.length)];
const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const toward = (from: Pt, to: Pt) => Math.atan2(to[0] - from[0], to[1] - from[1]);

/** Somewhere up high for it to settle: where it lands, how high that is, and where it takes its run-up from. */
export interface Perch {
  id: string;
  y: number;
  spot: Pt;
  approach: Pt;
  /** How likely it is to pick this one (see Cat.think). */
  weight: number;
  /** Which way it faces when it sleeps, and when it sits up to watch. */
  sleepFace: number;
  watchFace: number;
  /** The worker whose keyboard it's beside. */
  workerId?: string;
}

/** The lounge couch's seat cushions (the couch is at x 10..11, its back to the room, facing the TV) and the coffee table. */
const COUCH = { x: 10.62, y: 0.47, zs: [-1.35, 0.1, 1.45].map(z => z + LOUNGE.couch.z), runUpX: 11.75 };
const TABLE = { x: LOUNGE.table.x, z: LOUNGE.table.z + 0.2, y: 0.46, runUp: [LOUNGE.table.x, LOUNGE.table.z + 1.55] as Pt };
/** The sill, how high it is, and how far in from the wall's inside face its middle is (a ledge 0.2 deep). */
const SILL_IN = 0.09;
/** The windows with a clear floor in front of them: the ones over the kitchen counter, and the loft's, aren't. */
const SILL_WINDOWS = WINDOWS.filter((w) => (w.wall === 'south' || w.wall === 'west') && w.y0 < 2 && !(w.wall === 'south' && w.u < -12));

/** Everywhere it can settle, with the desks of workers who are at work first in line. */
export function perches(workers: readonly WorkerInfo[], wing: FloorShape, stay?: Area): Perch[] {
  const out = settleSpots(workers, wing);
  // A floor only the overview watches: just the spots it can see (the windows on the west wall are at its edge).
  if (!stay) return out;
  const seen: Area = { ...stay, minX: stay.minX - 1.8 };
  return out.filter((p) => inArea(seen, p.spot[0], p.spot[1]) && inArea(seen, p.approach[0], p.approach[1]));
}

/** On a project floor's long table, beside the laptop of each seat (the head's end of the table has no room), jumping up from the aisle beside its chair. */
function tableSpots(workers: readonly WorkerInfo[], wing: FloorShape): Perch[] {
  const table = tableOf(wing);
  const at = new Map(workers.map((w) => [w.deskId, w]));
  const out: Perch[] = [];
  for (const d of (table ? seatsOf(table) : []).map((id) => DESK_BY_ID.get(id)!).filter((d) => !d.table?.head)) {
    const approach = deskPoint(d, 0.75, 1.9);
    if (!walkable(approach[0], approach[1], wing)) continue;
    const w = at.get(d.id);
    out.push({ id: `${d.id}+`, y: DESK_SIZE.height, spot: deskPoint(d, 0.6, 0.3), approach, weight: w ? (w.status === 'working' ? 6 : 3.5) : 0.35, sleepFace: d.rotY - Math.PI / 2, watchFace: d.rotY + Math.PI, workerId: w?.id });
  }
  return out;
}

function settleSpots(workers: readonly WorkerInfo[], wing: FloorShape): Perch[] {
  const out: Perch[] = tableSpots(workers, wing);
  const at = new Map(workers.map((w) => [w.deskId, w]));
  for (const d of tableOf(wing) ? [] : builtDesks(wingLevel(wing))) {
    if (d.beanbag || d.station || d.room) continue;
    const w = at.get(d.id);
    for (const side of [1, -1]) {
      const approach = deskPoint(d, side * (DESK_SIZE.width / 2 + RUN_UP), 0.3);
      if (!walkable(approach[0], approach[1], wing)) continue;
      const weight = w ? (w.status === 'working' ? 6 : 3.5) : 0.35;
      // Looks toward the laptop, along the desk.
      const toLaptop = d.rotY + (side > 0 ? -Math.PI / 2 : Math.PI / 2);
      out.push({ id: `${d.id}${side > 0 ? '+' : '-'}`, y: DESK_SIZE.height, spot: deskPoint(d, side * 0.8, 0.3), approach, weight, sleepFace: toLaptop, watchFace: d.rotY + Math.PI, workerId: w?.id });
    }
  }
  for (const w of SILL_WINDOWS) {
    const south = w.wall === 'south';
    const spot: Pt = south ? [w.u, FLOOR.maxZ - SILL_IN] : [FLOOR.minX + SILL_IN, w.u];
    const approach: Pt = south ? [w.u, FLOOR.maxZ - RUN_UP - 0.1] : [FLOOR.minX + RUN_UP + 0.1, w.u];
    if (!walkable(approach[0], approach[1], wing)) continue;
    // Asleep along the sill; sitting up, it watches the street.
    out.push({ id: `${w.wall}${w.u}`, y: w.y0, spot, approach, weight: 2.2, sleepFace: south ? Math.PI / 2 : 0, watchFace: south ? 0 : -Math.PI / 2 });
  }
  for (const z of COUCH.zs) out.push({ id: `couch${z}`, y: COUCH.y, spot: [COUCH.x, z], approach: [COUCH.runUpX, z], weight: 2.2, sleepFace: Math.PI / 2 + (z > LOUNGE.couch.z ? 0.3 : -0.3), watchFace: Math.PI / 2 });
  out.push({ id: 'table', y: TABLE.y, spot: [TABLE.x, TABLE.z], approach: TABLE.runUp, weight: 1.4, sleepFace: -Math.PI / 2, watchFace: Math.PI });
  return out;
}

type Mode = 'perch' | 'floor' | 'pet';

export interface CatEnv {
  workers(): WorkerInfo[];
  /** Everyone on this floor, where they stand now. */
  people(): PeerInfo[];
  /** To everyone on this floor. */
  send(cat: CatState): void;
  /** How many rows the floor's back office is built out (see WING), or its long table: for getting round its desks too. */
  wing?(): FloorShape;
  /** A floor that is only watched from the overview keeps the cat in the part of it the camera sees. */
  stay?: Area;
}

type Leg = Omit<CatState, 'name' | 'elapsed'> & { start: number };

/**
 * A floor's cat, 卡皮. Most of its day it's asleep somewhere high: on a desk beside the keyboard of a
 * worker who's at work, a windowsill, the couch or the coffee table. Now and then it wakes, sits up to
 * watch, washes or stretches, and either settles again or hops down for a wander and a new spot. It
 * doesn't follow anyone about and it doesn't bark at anything; walk up and press E and it purrs. The
 * browsers draw it (client/features/cat/world.ts).
 */
export class Cat {
  private leg: Leg;
  private mode: Mode = 'perch';
  /** Where it is settled, when it is (`mode` is 'perch' or 'pet' on one). */
  private on?: Perch;
  private timer?: NodeJS.Timeout;
  private lastPet = 0;
  private stopped = false;
  /** How the office's JEV says it feels (see server/petmood/), until it says something else. */
  private feeling?: PetFeeling;

  constructor(
    readonly floorId: string,
    private env: CatEnv,
  ) {
    // Asleep somewhere high when the office opens, and up and about a while later.
    const first = this.choose() ?? { id: 'none', y: 0, spot: (env.stay ? OVERVIEW_SPOTS[0] : [11.8, 3.2]) as Pt, approach: [11.8, 3.2] as Pt, weight: 1, sleepFace: 0, watchFace: 0 };
    this.on = first.y > 0 ? first : undefined;
    this.leg = { path: [first.spot], speed: 0, act: 'sleep', face: first.sleepFace, fromY: first.y, toY: first.y, workerId: first.workerId, start: Date.now() - 60_000 };
    this.wake(rand(8000, 20_000));
  }

  view(): CatState {
    const { start, ...leg } = this.leg;
    return { name: CAT_NAME, ...leg, elapsed: Date.now() - start, ...(this.feeling ? { feeling: this.feeling } : {}) };
  }

  /** Where it is right now, and how high. */
  private here(): { at: Pt; y: number } {
    const p = catAt(this.leg, (Date.now() - this.leg.start) / 1000);
    return { at: [p.x, p.z], y: p.y };
  }

  /** Someone gave it a pat: it looks up, purrs and lets them. */
  pet(by: PeerInfo): boolean {
    if (by.floor !== this.floorId || by.y > 1.6) return false;
    const now = Date.now();
    if (now - this.lastPet < 600) return false;
    const { at, y } = this.here();
    if (Math.hypot(by.x - at[0], by.z - at[1]) > 3.5) return false;
    this.lastPet = now;
    // A pat while it's in the air or on the move: it finishes getting there first.
    if (catLegSeconds(this.leg) * 1000 > now - this.leg.start) return false;
    this.mode = 'pet';
    this.go([at], 0, 'purr', y, y, { face: toward(at, [by.x, by.z]), petBy: by.name, workerId: this.leg.workerId });
    this.wake(PET_MS, () => this.think());
    return true;
  }

  /** Says how it feels, to everyone on the floor (undefined takes it away). */
  setFeeling(feeling?: PetFeeling) {
    this.feeling = feeling;
    this.send();
  }

  /**
   * The office's JEV has told it what to do (server/petmood/): go there, do that for a while, and then its
   * own day goes on. A pat still comes first; it doesn't take over one that's going. False when it can't.
   * A cat up on a perch hops down first.
   */
  direct(o: PetOrder<CatOrderAct>): boolean {
    if (this.stopped || this.mode === 'pet') return false;
    this.feeling = o.feeling;
    const on = this.on;
    if (on && this.mode !== 'floor') {
      this.descend(on);
      this.wake(catLegSeconds(this.leg) * 1000 + 3200, () => this.settleAs(o));
    } else this.settleAs(o);
    return true;
  }

  /** From the floor: to where the order says, and what it says to do there. */
  private settleAs(o: PetOrder<CatOrderAct>) {
    if (this.stopped) return;
    const to = o.to;
    const { at } = this.here();
    const start = walkable(at[0], at[1], this.wing) ? at : nearestWalkable(at, this.wing);
    let perch: Perch | undefined;
    let spot: Pt = start;
    let face: number | undefined;
    if (to && 'desk' in to) perch = perches(this.env.workers(), this.wing, this.env.stay).find((p) => p.id === `${to.desk}+` || p.id === `${to.desk}-`);
    else if (to && 'sofa' in to) perch = this.choose(undefined, 'couch');
    else if (to) [spot, face] = [to.at, to.face];
    if (perch) spot = perch.approach;
    const speed = o.hurry ? WALK * 1.9 : WALK;
    if (o.act === 'zoom') {
      this.mode = 'floor';
      this.go([...route(start, spot, this.wing), ...lapPoints(spot, this.wing)], WALK * 2.6, 'sit', 0, 0, { face });
    } else if (perch) {
      const up = perch;
      this.mode = 'perch';
      this.on = up;
      this.go([...route(start, up.approach, this.wing), up.spot], speed, o.act, 0, up.y, { face: o.act === 'sit' ? up.watchFace : up.sleepFace, workerId: up.workerId });
    } else {
      this.mode = 'floor';
      this.go(route(start, spot, this.wing), speed, o.act, 0, 0, { face });
    }
    this.wake(catLegSeconds(this.leg) * 1000 + o.holdMs);
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
  }

  private send() {
    this.env.send(this.view());
  }

  private wake(ms: number, fn: () => void = () => this.think()) {
    clearTimeout(this.timer);
    if (this.stopped) return;
    this.timer = setTimeout(fn, ms);
  }

  private get wing(): FloorShape {
    return this.env.wing?.() ?? 0;
  }

  /** Starts a leg from where it is now. */
  private go(path: Pt[], speed: number, act: CatAct, fromY: number, toY: number, extra: Pick<CatState, 'face' | 'workerId' | 'petBy'> = {}) {
    this.leg = { path, speed, act, fromY, toY, ...extra, start: Date.now() };
    this.send();
  }

  /** A perch picked at random, the likelier ones likelier. */
  private choose(except?: Perch, kind?: string): Perch | undefined {
    const list = perches(this.env.workers(), this.wing, this.env.stay).filter((p) => p.id !== except?.id && (!kind || p.id.startsWith(kind)));
    let roll = Math.random() * list.reduce((n, p) => n + p.weight, 0);
    for (const p of list) {
      roll -= p.weight;
      if (roll <= 0) return p;
    }
    return list[0];
  }

  /** Picks what to do next. */
  private think() {
    if (this.stopped) return;
    const on = this.on;
    const roll = Math.random();
    if (on && this.mode !== 'floor') {
      // Settled up high. Mostly it stays put, dozing, sitting up and washing by turns.
      if (roll < 0.62) return this.rest(on);
      return this.descend(on);
    }
    // On the floor: back up onto something, or a wander.
    if (roll < 0.7) return this.climb();
    return this.wander();
  }

  /** What it does on its perch, for a while. */
  private rest(p: Perch) {
    this.mode = 'perch';
    const here = this.here().at;
    const sitsAtSill = p.id.startsWith('south') || p.id.startsWith('west');
    const options: [number, CatAct][] = [
      [sitsAtSill ? 2 : 6, 'sleep'],
      [sitsAtSill ? 4 : 2.5, 'sit'],
      [1.6, 'groom'],
    ];
    let roll = Math.random() * options.reduce((n, [w]) => n + w, 0);
    let act: CatAct = 'sleep';
    for (const [w, a] of options) {
      roll -= w;
      if (roll <= 0) {
        act = a;
        break;
      }
    }
    // Where it is already, so a settled cat doesn't shuffle about; it turns to a new way of lying.
    const face = act === 'sleep' ? p.sleepFace + (Math.random() < 0.3 ? Math.PI : 0) : act === 'sit' ? p.watchFace : p.sleepFace;
    this.go([here], 0, act, p.y, p.y, { face, workerId: p.workerId });
    this.wake(act === 'sleep' ? rand(45_000, 120_000) : act === 'sit' ? rand(14_000, 32_000) : rand(7000, 14_000));
  }

  /** Hops down off its perch, stretches where it lands, and then it's on the floor. */
  private descend(p: Perch) {
    const from = this.here().at;
    this.mode = 'floor';
    this.on = undefined;
    this.go([from, p.approach], WALK, 'stretch', p.y, 0, { face: toward(p.approach, p.spot) + Math.PI });
    // The jump, then a good stretch.
    this.wake(catLegSeconds(this.leg) * 1000 + rand(3200, 4200));
  }

  /** Strolls to a spot on the floor, sniffs about and sits a while. */
  private wander() {
    this.mode = 'floor';
    const { at } = this.here();
    let spot: Pt = at;
    for (let i = 0; i < 30; i++) {
      const room = this.env.stay ?? { minX: FLOOR.minX + 1.5, maxX: FLOOR.maxX - 1.5, minZ: FLOOR.minZ + 1.5, maxZ: FLOOR.maxZ - 1.5 };
      const p: Pt = [rand(room.minX, room.maxX), rand(room.minZ, room.maxZ)];
      if (walkable(p[0], p[1], this.wing) && dist(p, at) > 3 && dist(p, at) < 11) {
        spot = p;
        break;
      }
    }
    const pts = route(at, spot, this.wing);
    this.go(pts, WALK, Math.random() < 0.6 ? 'sniff' : 'sit', 0, 0, { face: rand(-Math.PI, Math.PI) });
    this.wake(catLegSeconds(this.leg) * 1000 + rand(5000, 12_000));
  }

  /** Walks to a perch and leaps up onto it. */
  private climb() {
    const target = this.choose(this.on);
    if (!target) return this.wander();
    const { at } = this.here();
    const start = walkable(at[0], at[1], this.wing) ? at : nearestWalkable(at, this.wing);
    const pts = [...route(start, target.approach, this.wing), target.spot];
    const settle: CatAct = target.id.startsWith('south') || target.id.startsWith('west') ? (Math.random() < 0.55 ? 'sit' : 'sleep') : Math.random() < 0.8 ? 'sleep' : 'sit';
    this.mode = 'perch';
    this.on = target;
    this.go(pts, WALK, settle, 0, target.y, { face: settle === 'sit' ? target.watchFace : target.sleepFace, workerId: target.workerId });
    this.wake(catLegSeconds(this.leg) * 1000 + (settle === 'sleep' ? rand(40_000, 100_000) : rand(14_000, 30_000)));
  }
}
