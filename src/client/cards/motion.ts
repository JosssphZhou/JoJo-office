// How a card moves in the hand. While you hold it, it follows your pointer closely, with a little weight; let go
// and it carries on with the speed you gave it. Left and right it spins freely, slowed by the air, and a detent
// pulls it face-on: a hard flick slips past the detent and spins the card round a few times, and once it slows
// the detent catches it and it settles face-on with a small overshoot. Up and down it
// tips on a spring. Held in the hand, it lifts toward you. A pointer resting on it turns it a little toward the
// pointer.

/** Radians per pixel of drag, per card width: a drag the card's width turns it half round. */
const TURN_PER_WIDTH = Math.PI;
/** Following the hand: how stiff, critically damped. */
const FOLLOW = 46;
/** The detent that brings the face back round, and the damping: low in the air, more near the face. */
const DETENT = 42;
const AIR = 0.9;
const NEAR_FACE = 5.2;
/** Spinning faster than SLIP radians a second it slips past the detent; slower than CATCH the detent holds. */
const CATCH = 5;
const SLIP = 13;
/** The spring up and down, its damping, and how far it may tip. */
const TIP = 70;
const TIP_DAMPING = 7;
const TIP_LIMIT = 1.15;
/** Lifting toward you when held. */
const LIFT = 170;
const LIFT_DAMPING = 18;
/** How far a resting pointer turns it, at the card's edge: enough to bring the glare onto the card. */
const LEAN = 0.22;
/** Fastest it can be flicked, in radians a second: four turns, which still reads as turning at 60 frames. */
const MAX_SPIN = 24;
/** Below these it has stopped. */
const STILL = 0.0015;
/** The longest single step of the simulation, in seconds. */
const SUBSTEP = 1 / 240;

function smoothstep(from: number, to: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

export class Motion {
  yaw = 0;
  pitch = 0;
  lift = 0;
  private yawV = 0;
  private pitchV = 0;
  private liftV = 0;
  private held = false;
  private lifted = false;
  private leanYaw = 0;
  private leanPitch = 0;
  private from = { x: 0, y: 0, yaw: 0, pitch: 0, width: 1 };
  private target = { yaw: 0, pitch: 0 };
  /** The pointer's recent speed, smoothed, in pixels a second. */
  private velocity = { x: 0, y: 0, t: 0, px: 0, py: 0 };

  get holding() {
    return this.held;
  }

  /** How fast it is turning left and right, in radians a second. */
  get spinRate() {
    return this.yawV;
  }

  /** How fast it is tipping, in radians a second: its top toward you is positive. */
  get tipRate() {
    return this.pitchV;
  }

  /** Takes hold at (x, y) on a card `width` pixels wide; a trackpad's two fingers turn it without lifting it. */
  grab(x: number, y: number, width: number, now: number, lift = true) {
    this.held = true;
    this.lifted = lift;
    this.from = { x, y, yaw: this.yaw, pitch: this.pitch, width: Math.max(1, width) };
    this.target = { yaw: this.yaw, pitch: this.pitch };
    this.velocity = { x: 0, y: 0, t: now, px: x, py: y };
  }

  drag(x: number, y: number, now: number) {
    if (!this.held) return;
    const k = TURN_PER_WIDTH / this.from.width;
    this.target.yaw = this.from.yaw + (x - this.from.x) * k;
    // Up and down gives way more and more past its limit, like a rubber band.
    const pitch = this.from.pitch + (y - this.from.y) * k;
    const soft = 0.6;
    this.target.pitch = Math.abs(pitch) <= soft ? pitch : Math.sign(pitch) * (soft + (Math.abs(pitch) - soft) * 0.35);
    const v = this.velocity;
    const dt = (now - v.t) / 1000;
    if (dt > 0.001) {
      const mix = Math.min(1, dt / 0.05);
      v.x += ((x - v.px) / dt - v.x) * mix;
      v.y += ((y - v.py) / dt - v.y) * mix;
      v.t = now;
      v.px = x;
      v.py = y;
    }
  }

  release(now: number) {
    if (!this.held) return;
    this.held = false;
    const k = TURN_PER_WIDTH / this.from.width;
    // A pointer that stopped before letting go throws nothing.
    const stale = Math.min(1, Math.max(0, (now - this.velocity.t - 40) / 80));
    const clamp = (w: number) => Math.max(-MAX_SPIN, Math.min(MAX_SPIN, w));
    this.yawV = clamp(this.velocity.x * k * (1 - stale));
    this.pitchV = clamp(this.velocity.y * k * (1 - stale)) * 0.6;
  }

  /** A shove sideways, from a trackpad swipe or a key. */
  spin(by: number) {
    this.yawV = Math.max(-MAX_SPIN, Math.min(MAX_SPIN, this.yawV + by));
  }

  /** Where a resting pointer is over the card, each from -0.5 to 0.5; null when it left. */
  lean(at: { x: number; y: number } | null) {
    this.leanYaw = at ? at.x * 2 * LEAN : 0;
    this.leanPitch = at ? at.y * 2 * LEAN : 0;
  }

  /** Moves it on by `dt` seconds, in small steps so the stiff springs stay steady; false once it has come to rest. */
  step(dt: number): boolean {
    const n = Math.max(1, Math.ceil(dt / SUBSTEP));
    for (let i = 0; i < n; i++) this.advance(dt / n);
    return this.settle();
  }

  private advance(dt: number) {
    if (this.held) {
      // Following the hand, critically damped: close behind it, never past it.
      this.yawV += (FOLLOW * FOLLOW * (this.target.yaw - this.yaw) - 2 * FOLLOW * this.yawV) * dt;
      this.pitchV += (FOLLOW * FOLLOW * (this.target.pitch - this.pitch) - 2 * FOLLOW * this.pitchV) * dt;
    } else {
      // The detent: strongest a quarter turn from the face, nothing at the back, so a spin can carry it over;
      // and the faster the card spins, the less it grips.
      const off = this.yaw - this.leanYaw;
      const nearFace = (1 + Math.cos(off)) / 2;
      const grip = 1 - smoothstep(CATCH, SLIP, Math.abs(this.yawV));
      this.yawV += (-DETENT * grip * Math.sin(off) - (AIR + NEAR_FACE * nearFace * nearFace * grip) * this.yawV) * dt;
      this.pitchV += (-TIP * (this.pitch - this.leanPitch) - TIP_DAMPING * this.pitchV) * dt;
    }
    this.yaw += this.yawV * dt;
    this.pitch += this.pitchV * dt;
    if (Math.abs(this.pitch) > TIP_LIMIT) {
      this.pitch = Math.sign(this.pitch) * TIP_LIMIT;
      this.pitchV *= -0.3;
    }
    this.liftV += (LIFT * ((this.held && this.lifted ? 1 : 0) - this.lift) - LIFT_DAMPING * this.liftV) * dt;
    this.lift += this.liftV * dt;
  }

  private settle(): boolean {
    if (this.held) return true;
    const turns = Math.round((this.yaw - this.leanYaw) / (2 * Math.PI));
    const still =
      Math.abs(this.yawV) < STILL &&
      Math.abs(this.pitchV) < STILL &&
      Math.abs(this.liftV) < STILL &&
      Math.abs(this.yaw - this.leanYaw - turns * 2 * Math.PI) < STILL &&
      Math.abs(this.pitch - this.leanPitch) < STILL &&
      Math.abs(this.lift) < STILL;
    if (!still) return true;
    // At rest: forget the whole turns it made, so the numbers stay small.
    this.yaw = this.leanYaw;
    this.pitch = this.leanPitch;
    this.lift = 0;
    this.yawV = this.pitchV = this.liftV = 0;
    return false;
  }
}
