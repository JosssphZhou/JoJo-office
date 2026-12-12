// The owl called over (summon.ts): someone presses the call key, the owl drops whatever it's doing (an
// errand is only a picture of work already done: index.ts puts its letter down for it), flies to them and
// keeps them company on the wing, a little behind them and off to one side, and flies
// home after a while with nobody using it. Pure (three's math only), so the tests can fly it: summon.ts
// hands it where the owl is and the spot by the caller it keeps to each frame, and index.ts puts the
// model where it says.
//
// The way there is the walk's way (walking/walkto.ts: out through the loft's door at the top of the
// stairs, round the walls downstairs), flown above the desks and people, and below the loft's floor
// where the hall runs under it.
import * as THREE from 'three';
import { FLOOR, LOFT } from '../../../shared/layout';
import type { FloorShape } from '../../../shared/long-table';
import { wayTo } from '../walking/walkto';

export const CALL = {
  /** From the key to takeoff: the caller's whistle, and the owl turning to it (s). */
  react: 0.3,
  /** By the caller this long with nobody using it, it flies home (s). */
  stay: 20,
} as const;

/** The owl's size at home (its model's), and flying by its caller. */
export const HOME_SCALE = 0.8;
export const FOLLOW_SCALE = 0.55;

/**
 * Keeping up with the caller: how quick it is to follow (rad/s of a critically damped spring: the higher,
 * the less it lags), quicker up and down so it keeps level with them on the stairs, how far it bobs with
 * its beats (m) and how fast (rad/s), and the slow circle it flies while they stand still (m, rad/s).
 */
const FOLLOW = { pull: 6.5, pullUp: 11, bob: 0.06, bobRate: 2.6, circle: 0.18, circleRate: 0.9 };
/** The longest step the follow is worked out in (s). */
const STEP = 1 / 120;

/** How fast it flies to a caller and home again (m/s), and the shortest and longest flight (s). */
const COME = { speed: 11, min: 1.1, max: 2.2 };
const GO = { speed: 6.5, min: 1.6, max: 4.5 };

/** Flying heights: across the loft, across the hall, under the loft's floor, and through the balcony door. */
const UP_Y = LOFT.y + 1.7;
const HALL_Y = 2.55;
const UNDER_Y = 2.2;
const BALCONY_Y = 1.7;

export type CallPhase = 'idle' | 'pending' | 'coming' | 'beside' | 'leaving';

/** A place and the way it faces (rotation about y; at 0 it faces +z). */
export interface Where {
  at: THREE.Vector3;
  yaw: number;
}

/** The owl's pose while the call has it: as flight.ts's Pose, and its size. */
export interface CallPose {
  at: THREE.Vector3;
  yaw: number;
  /** 0 folded … 1 spread. */
  spread: number;
  flapping: boolean;
  lean: number;
  scale: number;
}

/** What the owl and the caller are doing this frame. */
export interface CallScene {
  /** Where the owl is now: drawn, or where it comes back into sight from when it's out of it. */
  owl: Where;
  /** The spot by the caller it keeps to, and the way they face; null once they're gone from here. */
  target: Where | null;
  /** Where the owl lives now. */
  home: Where;
  /** How far the floor is built out (see walkto.ts). */
  wing?: FloorShape;
  /** Flying by the caller: holds a point on the caller's side of any wall (follow.ts), and says whether it had to. */
  clear?: (p: THREE.Vector3) => boolean;
}

const under = (x: number, z: number) => x > LOFT.minX && x < LOFT.maxX && z > LOFT.minZ && z < LOFT.maxZ;
/** Whether `p` is up in the loft. */
const upstairs = (p: THREE.Vector3) => p.y > LOFT.y - 0.5 && under(p.x, p.z);
const flat = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

/**
 * The points of a flight from `from` to `to`: up off where it is, the walk's corners at flying height
 * (out of the loft through its door), and down onto `to` from above and behind.
 */
export function callPath(from: THREE.Vector3, to: THREE.Vector3, wing: FloorShape = 0): THREE.Vector3[] {
  const corners = wayTo(from, to, wing).filter((c) => flat(c, from) > 0.8 && flat(c, to) > 0.8);
  const fromUp = upstairs(from);
  const toUp = upstairs(to);
  // Corners over the loft next to an end that's up there are up there too; the rest are downstairs.
  const up = corners.map(() => false);
  if (fromUp) for (let i = 0; i < corners.length && under(corners[i].x, corners[i].z); i++) up[i] = true;
  if (toUp) for (let i = corners.length - 1; i >= 0 && under(corners[i].x, corners[i].z); i--) up[i] = true;
  const height = (c: { x: number; z: number }, isUp: boolean) => (isUp ? UP_Y : c.z > FLOOR.maxZ - 1 ? BALCONY_Y : under(c.x, c.z) ? UNDER_Y : HALL_Y);
  const pts = [from.clone(), from.clone().add(new THREE.Vector3(0, 0.45, 0))];
  corners.forEach((c, i) => {
    // Through the loft's door, at the height of its opening, between a corner up there and one down here.
    if (i > 0 && up[i] !== up[i - 1]) {
      const inside = up[i] ? c : corners[i - 1];
      pts.push(new THREE.Vector3(LOFT.minX - 0.5, LOFT.y + 1.3, inside.z));
    }
    pts.push(new THREE.Vector3(c.x, height(c, up[i]), c.z));
  });
  // Straight across one room: over the middle, a little higher than both ends.
  if (!corners.length) pts.push(from.clone().lerp(to, 0.5).setY(Math.max(from.y, to.y) + (fromUp === toUp ? 0.6 : 1)));
  // In from above and behind, the way it's coming, and down onto the spot.
  const last = pts[pts.length - 1];
  const dir = new THREE.Vector3(to.x - last.x, 0, to.z - last.z);
  if (dir.lengthSq() < 1e-6) dir.set(0, 0, 1);
  dir.normalize();
  pts.push(to.clone().addScaledVector(dir, -0.7).add(new THREE.Vector3(0, 0.6, 0)), to.clone());
  // Points closer than a hand's width make the curve kink.
  return pts.filter((p, i) => i === 0 || p.distanceTo(pts[i - 1]) > 0.15 || i === pts.length - 1);
}

const smooth = (k: number) => k * k * (3 - 2 * k);
const clamp01 = (k: number) => Math.min(1, Math.max(0, k));
/** The shortest turn from angle `a` to `b`. */
const turn = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

interface Leg {
  curve: THREE.CatmullRomCurve3;
  /** Where it was going when it set off: a caller who walks on meanwhile is followed from there. */
  end: THREE.Vector3;
  t0: number;
  seconds: number;
  scale: [number, number];
}

/**
 * The call, from the key to the owl being home again: turning to the whistle ('pending'), on its way
 * ('coming'), on the caller's shoulder ('beside') and flying home ('leaving'). Times are in seconds.
 */
export class OwlCall {
  phase: CallPhase = 'idle';
  /** Who called it: '' for you, else a teammate's id. */
  who = '';
  private calledAt = 0;
  /** Called again while it was out of its home: it sets off from where it is, with no pause. */
  private fromAir = false;
  private leg: Leg | null = null;
  private usedAt = 0;
  /** Flying by the caller: where it is and how fast it goes (before its bob and circle), and the frame before. */
  private readonly pos = new THREE.Vector3();
  private readonly vel = new THREE.Vector3();
  private readonly spot = new THREE.Vector3();
  private stepAt = 0;
  /** 0 while the caller walks … 1 once they've stood still a moment: how much it circles. */
  private still = 0;
  /** Where it was drawn last, and how big. */
  private readonly last = new THREE.Vector3();
  private lastScale = HOME_SCALE;
  /** Sent home (see home): it turns for home on the next step. */
  private homing = false;

  /** `who` called it at `now`. The one it's already with or on its way to only keeps it longer. */
  call(who: string, now: number): void {
    if ((this.phase === 'coming' || this.phase === 'beside') && who === this.who) {
      this.usedAt = now;
      return;
    }
    this.fromAir = this.phase === 'coming' || this.phase === 'beside' || this.phase === 'leaving';
    this.homing = false;
    this.who = who;
    this.calledAt = now;
    this.usedAt = now;
    this.phase = 'pending';
    this.leg = null;
  }

  /** Someone used it (E at it): it stays a while longer. */
  touch(now: number): void {
    this.usedAt = now;
  }

  /** Sent home by its caller (the call key again): waiting to set off, it doesn't; on its way or flying by them, it turns for home now. */
  home(): void {
    if (this.phase === 'pending') this.drop();
    else if (this.phase === 'coming' || this.phase === 'beside') this.homing = true;
  }

  /** Stops the call at once: an errand takes the owl, or the floor you're on changed. */
  drop(): void {
    this.homing = false;
    this.phase = 'idle';
    this.leg = null;
    this.fromAir = false;
  }

  /** Whether it's out of its home because of the call (not just turning to the whistle). */
  get away(): boolean {
    return this.phase === 'coming' || this.phase === 'beside' || this.phase === 'leaving';
  }

  /** Each frame: where the call puts the owl, or null when the call doesn't have it (it's home, or on its errand). */
  step(now: number, s: CallScene): CallPose | null {
    if (this.homing) {
      this.homing = false;
      if (this.phase === 'coming' || this.phase === 'beside') this.fly('leaving', this.last, s.home.at, now, s.wing, this.lastScale);
    }
    if (this.phase === 'pending') {
      if (!s.target) {
        this.drop();
        return null;
      }
      // Whatever it's on, an errand or its perch, it sets off once it has turned to the whistle.
      if (!this.fromAir && now - this.calledAt < CALL.react) return null;
      this.fly('coming', s.owl.at, s.target.at, now, s.wing, this.fromAir ? this.lastScale : HOME_SCALE);
    }
    if (this.phase === 'coming') {
      if (!s.target) this.fly('leaving', this.last, s.home.at, now, s.wing, this.lastScale);
      else {
        const p = this.along(now, s.target);
        if (!p.done) return this.keep(p.pose);
        this.phase = 'beside';
        this.usedAt = now;
        this.pos.copy(s.target.at);
        this.vel.set(0, 0, 0);
        this.spot.copy(s.target.at);
        this.stepAt = now;
        this.still = 0;
      }
    }
    if (this.phase === 'beside') {
      if (!s.target || now - this.usedAt > CALL.stay) this.fly('leaving', this.last, s.home.at, now, s.wing, this.lastScale);
      else return this.keep(this.follow(now, s.target, s.clear));
    }
    if (this.phase === 'leaving') {
      const p = this.along(now, s.home);
      if (!p.done) return this.keep(p.pose);
      this.drop();
    }
    return null;
  }

  private keep(p: CallPose): CallPose {
    this.last.copy(p.at);
    this.lastScale = p.scale;
    return p;
  }

  private fly(phase: 'coming' | 'leaving', from: THREE.Vector3, to: THREE.Vector3, now: number, wing: FloorShape = 0, scale: number) {
    const curve = new THREE.CatmullRomCurve3(callPath(from, to, wing), false, 'centripetal');
    const pace = phase === 'coming' ? COME : GO;
    const seconds = THREE.MathUtils.clamp(curve.getLength() / pace.speed, pace.min, pace.max);
    this.phase = phase;
    this.fromAir = false;
    this.leg = { curve, end: to.clone(), t0: now, seconds, scale: [scale, phase === 'coming' ? FOLLOW_SCALE : HOME_SCALE] };
    this.last.copy(from);
  }

  /**
   * Flying by the caller at `now`: it chases the spot by them with a little lag, beating its wings and
   * bobbing with the beats, turned the way it flies while they walk and the way they face once they stop,
   * and circling the spot slowly while they stand still.
   */
  private follow(now: number, to: Where, clear?: (p: THREE.Vector3) => boolean): CallPose {
    const dt = Math.min(0.1, Math.max(0, now - this.stepAt));
    this.stepAt = now;
    const moved = dt > 0 ? flat(to.at, this.spot) / dt : 0;
    this.spot.copy(to.at);
    this.still += ((moved < 0.3 ? 1 : 0) - this.still) * (1 - Math.exp(-(moved < 0.3 ? 1.2 : 6) * dt));
    // A critically damped spring: no overshoot, and the further the spot runs off, the faster it goes after it.
    const spring = (w: number, d: number, v: number) => w * w * d - 2 * w * v;
    // In small steps: a long frame taken in one would throw it about.
    for (let left = dt; left > 1e-6; left -= STEP) {
      const h = Math.min(STEP, left);
      this.vel.x += spring(FOLLOW.pull, to.at.x - this.pos.x, this.vel.x) * h;
      this.vel.y += spring(FOLLOW.pullUp, to.at.y - this.pos.y, this.vel.y) * h;
      this.vel.z += spring(FOLLOW.pull, to.at.z - this.pos.z, this.vel.z) * h;
      this.pos.addScaledVector(this.vel, h);
    }
    // Never through a wall to keep up: held to the caller's side of it, it slides along it.
    if (clear?.(this.pos)) this.vel.multiplyScalar(0.8);
    const speed = Math.hypot(this.vel.x, this.vel.z);
    const r = FOLLOW.circle * this.still;
    const a = now * FOLLOW.circleRate;
    const at = this.pos.clone().add(new THREE.Vector3(Math.cos(a) * r, Math.sin(now * FOLLOW.bobRate) * FOLLOW.bob, Math.sin(a) * r));
    clear?.(at);
    // Turned the way it flies once it's going at a walk, the way the caller faces as it hovers; the circle turns it a little too.
    const going = smooth(clamp01((speed - 0.4) / 1.2));
    const ahead = Math.atan2(this.vel.x, this.vel.z);
    const circling = a + Math.PI / 2;
    const rest = to.yaw + turn(to.yaw, circling) * 0.25 * this.still;
    const yaw = rest + turn(rest, ahead) * going;
    return { at, yaw, spread: 1, flapping: true, lean: 0.08 + 0.4 * going, scale: FOLLOW_SCALE };
  }

  /** On the way to `to` at `now`: quick off the mark, slowing to land, wings still for the last stretch. */
  private along(now: number, to: Where): { pose: CallPose; done: boolean } {
    const leg = this.leg!;
    const k = clamp01((now - leg.t0) / leg.seconds);
    const e = smooth(k);
    // A caller who walked on since it set off: it bends its way after them, all of it by the end.
    const at = leg.curve.getPointAt(e).add(to.at.clone().sub(leg.end).multiplyScalar(smooth(k)));
    const ahead = leg.curve.getTangentAt(Math.min(0.999, Math.max(0.001, e)));
    const flying = Math.atan2(ahead.x, ahead.z);
    // Turned the way it flies, and round to the way the caller (or its perch) faces as it comes down.
    const yaw = flying + turn(flying, to.yaw) * smooth(clamp01((k - 0.8) / 0.2));
    const landing = k > 0.78;
    return {
      done: k >= 1,
      pose: { at, yaw, spread: 1, flapping: !landing || ahead.y > 0.3, lean: landing ? 0.1 : 0.5, scale: THREE.MathUtils.lerp(leg.scale[0], leg.scale[1], smooth(clamp01((k - 0.4) / 0.6))) },
    };
  }
}
