import type * as THREE from 'three';
import { ELEVATOR, ELEVATOR_CAR, ELEVATOR_FRONT } from '../../../shared/layout';
import { pathLength, type Pt } from '../../../shared/nav';
import { ESCORT_MS } from '../../../shared/visitor-rules';
import type { SecurityPerson as Person } from './guard-model';
import { behind, wrap } from '../workers/sendoff';
import type { StairGuard } from './world';

/*
 * A visitor seen out by Security (guard.escort, see shared/visitor-rules.ts): a guard comes over
 * from the stairs (or out of the elevator, if that's nearer), takes them by the shoulder and walks
 * them into the elevator, then goes back. Everyone on the floor sees the same walk, played on each
 * page, since the server takes no steps from a visitor meanwhile. The one being walked out can't do
 * anything until the office has put them in the lobby (floor.enter) or says it's over.
 */

/** Seconds: the guard's hand going on the shoulder, and turning round in the car as the doors shut. */
const GRAB = 0.5;
const BOARD = 0.5;
/** How long it all has to fit in, with a little to spare before the office moves the visitor. */
const BUDGET = ESCORT_MS / 1000 - GRAB - BOARD - 0.4;
/** How fast they go (m/s): no slower than a stroll, no faster than a run (a walk is 4.6, see player/index.ts). */
const SLOWEST = 2.4;
const FASTEST = 7.5;
/** How far behind the visitor the guard keeps, hand on their shoulder. */
const HOLD = 0.72;
/** The guard walks back at an easy pace. */
const HOME_SPEED = 2.8;
/** The visitor lets go of the page after this long even if the office never says it's over. */
export const RELEASE_AFTER_MS = ESCORT_MS + 5000;

/** In front of the elevator's doors, and inside its car. */
const DOORS: Pt = [ELEVATOR.x, ELEVATOR_FRONT + 0.7];
const CAR: Pt = [ELEVATOR.x, (ELEVATOR_CAR.minZ + ELEVATOR_CAR.maxZ) / 2];

/** Where someone is, as this page shows them. */
export interface Standing {
  x: number;
  y: number;
  z: number;
  rotY: number;
}

/** What an escort is played with, on this page. */
export interface EscortHost {
  /** Whether that's you. */
  isMe(id: string): boolean;
  /** Where someone on your floor stands right now (you, or how you see them), or null if they're not here. */
  whereIs(id: string): Standing | null;
  /**
   * The way between two points on this floor, round what's in the way: null where there's no office
   * floor to walk (a map of its own, the roof, the garage), and they go straight.
   */
  route(from: Pt, to: Pt): Pt[] | null;
  /** Whether there's an elevator here to be put in (the office's own floor). */
  hasElevator(): boolean;
  /** The guard on watch at the stairs, if this floor has one. */
  posted(): StairGuard | null;
  /** A guard called out to help, and where to put it. */
  callOut(): Person;
  parent(): THREE.Object3D;
  /** Opens or shuts the elevator's doors. */
  doors(open: boolean): void;
  /** You're being walked out: nothing you press does anything (see EscortLock in index.ts). */
  lock(): void;
  /** It's over for you: `inLobby` when the office already put you on the lobby floor, else you're put in the car here. */
  release(inLobby: boolean): void;
  /** Writes where a visitor walking past is to how this page shows them (their peer record). */
  show(id: string, at: Standing, moving: boolean): void;
}

type Phase = 'fetch' | 'grab' | 'march' | 'board' | 'wait' | 'home';

interface Run {
  visitor: string;
  mine: boolean;
  guard: Person;
  /** The one on watch at the stairs (back to its post after), or one called out for this (put away after). */
  stair: StairGuard | null;
  /** Where the guard came from, and goes back to. */
  home: Pt;
  homeRotY: number;
  phase: Phase;
  t: number;
  /** The guard's way, and the corner it's headed for. */
  gWay: Pt[];
  gNext: number;
  /** The visitor's way into the car. */
  vWay: Pt[];
  vNext: number;
  speed: number;
  /** The visitor: where they are, which way they face, whether they're walking. Null once they're gone from here. */
  v: Standing | null;
  moving: boolean;
  trail: Pt[];
  /** Where the guard steps round to as it takes hold: behind the visitor, the way they're going. */
  grab: { from: Pt; to: Pt } | null;
  y: number;
  /** The office said it's over. */
  done: boolean;
}

/** Moves (x, z) `dist` along `way` from corner `next`: the corner it's headed for now, and which way it went. */
export function along(at: { x: number; z: number }, way: Pt[], next: number, dist: number): { next: number; heading: number | null } {
  let heading: number | null = null;
  let left = dist;
  while (next < way.length && left > 0) {
    const [tx, tz] = way[next];
    const dx = tx - at.x;
    const dz = tz - at.z;
    const d = Math.hypot(dx, dz);
    if (d > 1e-4) heading = Math.atan2(dx, dz);
    if (d <= left) {
      at.x = tx;
      at.z = tz;
      left -= d;
      next++;
    } else {
      at.x += (dx / d) * left;
      at.z += (dz / d) * left;
      left = 0;
    }
  }
  return { next, heading };
}

/** `p` pulled `by` meters towards `to`, stopping short of it. */
const toward = (p: Pt, to: Pt, by: number): Pt => {
  const d = Math.hypot(to[0] - p[0], to[1] - p[1]);
  if (d <= by) return p;
  return [p[0] + ((to[0] - p[0]) / d) * by, p[1] + ((to[1] - p[1]) / d) * by];
};

export class Escorts {
  private runs = new Map<string, Run>();
  /** When your own escort lets go of the page by itself (see RELEASE_AFTER_MS), or 0. */
  private releaseAt = 0;

  constructor(private host: EscortHost) {}

  /** Whether you're being walked out right now. */
  get locked(): boolean {
    return this.releaseAt > 0;
  }

  /**
   * Where you stand and face while you're walked out, whether you're walking, and whether you're in the
   * car yet (turned to face out), for the camera to follow; null when you aren't.
   */
  mine(): { at: Standing; moving: boolean; aboard: boolean } | null {
    if (!this.locked) return null;
    for (const r of this.runs.values()) if (r.mine && r.v) return { at: r.v, moving: r.moving, aboard: r.phase === 'board' || r.phase === 'wait' };
    return null;
  }

  /** The office has sent Security for `visitor`. */
  start(visitor: string, now: number) {
    if (this.runs.has(visitor)) return;
    const at = this.host.whereIs(visitor);
    // Not on your floor: you don't see it.
    if (!at) return;
    const mine = this.host.isMe(visitor);
    const here: Pt = [at.x, at.z];
    // On the office's floor, with its elevator to be put in; anywhere else they go straight.
    const walkable = Math.abs(at.y) < 0.6 && this.host.route(here, DOORS) !== null;
    const lift = walkable && this.host.hasElevator();
    const route = (from: Pt, to: Pt) => this.host.route(from, to) ?? [from, to];
    // Into the car, or (with no elevator here) a few steps on the way they face, away from the guard behind them.
    const ahead: Pt = [at.x + Math.sin(at.rotY) * 4, at.z + Math.cos(at.rotY) * 4];
    const out = () => (lift ? [...route(here, DOORS), CAR] : [here, ahead]);
    // Where a guard could come from: the post at the stairs, unless its guard is out already, or the
    // elevator; whichever lets them walk it in the time there is at the gentler pace.
    const stair = this.host.posted();
    const starts: { from: Pt; rotY: number; stair: StairGuard | null }[] = [];
    if (walkable && stair && !stair.away && this.host.route(here, [stair.post.x, stair.post.z])) starts.push({ from: [stair.post.x, stair.post.z], rotY: stair.post.rotY, stair });
    if (lift) starts.push({ from: CAR, rotY: 0, stair: null });
    // Too far from both for the time there is (or no floor to walk here): one steps up from nearby,
    // behind them, on the side away from the elevator if they're to be walked to it.
    const away = lift ? Math.atan2(here[0] - CAR[0], here[1] - CAR[1]) : at.rotY + Math.PI;
    const near: Pt = [at.x + Math.sin(away) * 3.2, at.z + Math.cos(away) * 3.2];
    if (!walkable || this.host.route(here, near)) starts.push({ from: near, rotY: away + Math.PI, stair: null });
    const plans = starts.map((s) => {
      const meet = toward(here, s.from, 0.85);
      const gWay = route(s.from, meet);
      const vWay = out();
      return { ...s, gWay, vWay, length: pathLength(gWay) + pathLength(vWay) };
    });
    const plan = plans.find((p) => p.length / BUDGET <= FASTEST * 0.85) ?? plans.reduce((a, b) => (b.length < a.length ? b : a));
    let guard: Person;
    if (plan.stair) {
      guard = plan.stair.person;
      plan.stair.leavePost();
    } else {
      guard = this.host.callOut();
      guard.root.position.set(plan.from[0], at.y, plan.from[1]);
      guard.root.rotation.y = plan.rotY;
      this.host.parent().add(guard.root);
    }
    this.runs.set(visitor, {
      visitor,
      mine,
      guard,
      stair: plan.stair,
      home: plan.from,
      homeRotY: plan.rotY,
      phase: 'fetch',
      t: 0,
      gWay: plan.gWay,
      gNext: 1,
      vWay: plan.vWay,
      vNext: 1,
      speed: Math.min(FASTEST, Math.max(SLOWEST, plan.length / BUDGET)),
      v: { ...at, y: walkable ? 0 : at.y },
      moving: false,
      trail: [here],
      grab: null,
      y: walkable ? 0 : at.y,
      done: false,
    });
    if (mine) {
      this.releaseAt = now + RELEASE_AFTER_MS;
      this.host.lock();
    }
  }

  /** The office says it's over for `visitor`: they're in the lobby (or back by its elevator). */
  done(visitor: string) {
    const r = this.runs.get(visitor);
    if (!r) return;
    r.done = true;
    if (r.mine && this.locked) this.letGo(false);
    this.dropVisitor(r);
  }

  /**
   * You arrived on another floor (the office put you in the lobby, say): your own escort is over, and
   * the ones you were watching are left behind with the floor, their guards back on watch.
   */
  arrived() {
    if (this.locked) this.letGo(true);
    for (const r of [...this.runs.values()]) {
      if (r.mine) {
        this.dropVisitor(r);
        continue;
      }
      this.finish(r);
    }
  }

  /** Everything at once: the map changed, say. */
  clear() {
    if (this.locked) this.letGo(true);
    for (const r of [...this.runs.values()]) this.finish(r);
  }

  private letGo(inLobby: boolean) {
    this.releaseAt = 0;
    this.host.release(inLobby);
  }

  /** The visitor's part is over here (they're gone, or the office has them): the guard lets go and heads back. */
  private dropVisitor(r: Run) {
    r.v = null;
    r.moving = false;
    if (r.phase !== 'home') this.goHome(r);
  }

  private goHome(r: Run) {
    // Left standing at the doors it saw shut: they open again for whoever's next.
    if ((r.phase === 'board' || r.phase === 'wait') && !r.mine && this.host.hasElevator()) this.host.doors(true);
    r.guard.holdOn(false);
    r.phase = 'home';
    r.t = 0;
    const from: Pt = [r.guard.root.position.x, r.guard.root.position.z];
    r.gWay = this.host.route(from, r.home) ?? [from, r.home];
    r.gNext = 1;
  }

  /** Done with: the guard back at its post, or put away. */
  private finish(r: Run) {
    this.runs.delete(r.visitor);
    if (r.stair) r.stair.backOnPost();
    else r.guard.root.removeFromParent();
  }

  update(dt: number, t: number, now: number) {
    if (this.locked && now >= this.releaseAt) {
      this.letGo(false);
      for (const r of this.runs.values()) if (r.mine) this.dropVisitor(r);
    }
    for (const r of [...this.runs.values()]) this.step(r, dt, t);
  }

  private step(r: Run, dt: number, t: number) {
    r.t += dt;
    const g = r.guard.root.position;
    const v = r.v;
    let guardMoving = false;
    let pace = r.speed / 4.6;
    if (r.phase === 'fetch') {
      const went = along(g, r.gWay, r.gNext, r.speed * dt);
      r.gNext = went.next;
      if (went.heading !== null) r.guard.root.rotation.y = went.heading;
      guardMoving = r.gNext < r.gWay.length;
      // The visitor turns to see who's coming.
      if (v) v.rotY += wrap(Math.atan2(g.x - v.x, g.z - v.z) - v.rotY) * Math.min(1, dt * 6);
      if (!guardMoving) {
        r.phase = 'grab';
        r.t = 0;
        r.guard.reach();
        r.guard.holdOn(true);
        if (v) {
          // Round behind them, the way they'll be walked, so the guard follows rather than leads.
          const next = r.vWay[1] ?? [v.x + Math.sin(v.rotY), v.z + Math.cos(v.rotY)];
          const d = Math.hypot(next[0] - v.x, next[1] - v.z) || 1;
          const to: Pt = [v.x - ((next[0] - v.x) / d) * HOLD, v.z - ((next[1] - v.z) / d) * HOLD];
          r.grab = { from: [g.x, g.z], to };
          r.trail = [to, [v.x, v.z]];
        }
      }
    } else if (r.phase === 'grab') {
      if (v) {
        if (r.grab) {
          const k = Math.min(1, r.t / GRAB);
          g.x = r.grab.from[0] + (r.grab.to[0] - r.grab.from[0]) * k;
          g.z = r.grab.from[1] + (r.grab.to[1] - r.grab.from[1]) * k;
          guardMoving = k < 1;
        }
        r.guard.root.rotation.y += wrap(Math.atan2(v.x - g.x, v.z - g.z) - r.guard.root.rotation.y) * Math.min(1, dt * 10);
        const next = r.vWay[1];
        if (next) v.rotY += wrap(Math.atan2(next[0] - v.x, next[1] - v.z) - v.rotY) * Math.min(1, dt * 10);
      }
      if (r.t >= GRAB) {
        r.phase = 'march';
        r.t = 0;
      }
    } else if (r.phase === 'march') {
      if (v) {
        const went = along(v, r.vWay, r.vNext, r.speed * dt);
        r.vNext = went.next;
        if (went.heading !== null) v.rotY += wrap(went.heading - v.rotY) * Math.min(1, dt * 12);
        r.moving = r.vNext < r.vWay.length;
        const last = r.trail[r.trail.length - 1];
        if (Math.hypot(v.x - last[0], v.z - last[1]) > 0.05) r.trail.push([v.x, v.z]);
        // The guard keeps a hand on their shoulder, a step behind, and stops at the doors.
        const spot = behind(r.trail, HOLD);
        if (spot) {
          let [x, z] = spot;
          if (this.host.hasElevator() && z < ELEVATOR_FRONT + 0.3 && Math.abs(x - ELEVATOR.x) < ELEVATOR.width) z = ELEVATOR_FRONT + 0.3;
          guardMoving = Math.hypot(x - g.x, z - g.z) > 0.01;
          g.x = x;
          g.z = z;
        }
        r.guard.root.rotation.y += wrap(Math.atan2(v.x - g.x, v.z - g.z) - r.guard.root.rotation.y) * Math.min(1, dt * 10);
        if (!r.moving) {
          r.phase = 'board';
          r.t = 0;
          r.guard.holdOn(false);
        }
      } else this.goHome(r);
    } else if (r.phase === 'board') {
      // Turned round in the car to face out, and the doors shut on them.
      if (v) v.rotY += wrap((this.host.hasElevator() ? 0 : v.rotY) - v.rotY) * Math.min(1, dt * 8);
      if (r.t >= BOARD) {
        // (Not on the visitor's own page: they watch from in front of the car until the office takes them down.)
        if (this.host.hasElevator() && !r.mine) this.host.doors(false);
        r.phase = 'wait';
        r.t = 0;
      }
    } else if (r.phase === 'wait') {
      // The guard sees the doors shut, and goes back once the office has taken the visitor away (or it's been a while).
      if (!r.mine && r.t >= 2.5) this.goHome(r);
    } else {
      pace = HOME_SPEED / 4.6;
      const went = along(g, r.gWay, r.gNext, HOME_SPEED * dt);
      r.gNext = went.next;
      if (went.heading !== null) r.guard.root.rotation.y += wrap(went.heading - r.guard.root.rotation.y) * Math.min(1, dt * 10);
      guardMoving = r.gNext < r.gWay.length;
      if (!guardMoving) {
        this.finish(r);
        return;
      }
    }
    g.y = r.y;
    r.guard.update(dt, t, guardMoving, false, pace);
    if (v && !r.mine) this.host.show(r.visitor, v, r.moving);
  }
}

/** Where the elevator's car is, for the tests. */
export const ESCORT_CAR = CAR;
