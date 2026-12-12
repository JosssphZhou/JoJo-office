// How the avatar moves inside its card, apart from the card: on softer springs than the card's, so it trails the
// card and catches up with a little overshoot. It looks at your pointer, wherever it is over the card or dragging
// it, and the harder the card moves, the more it looks the way the card goes (interior.ts); it keeps facing out
// of the window as the card turns, floats up toward the window while the card is held, and leans into the way
// the card moves.

export interface AvatarPose {
  /** Its turn left and right, and its nod (top toward you), in radians, against the card. */
  turn: number;
  nod: number;
  /** How far it has floated up toward the window, 0 to 1. */
  float: number;
  /** Its lean toward the way the card moves, in radians. */
  roll: number;
}

/** Each spring's stiffness (radians a second) and damping ratio: under 1 overshoots. */
const SPRINGS: Record<keyof AvatarPose, [number, number]> = {
  turn: [11, 0.5],
  nod: [11, 0.55],
  float: [9, 0.55],
  roll: [8, 0.4],
};
const STILL = 0.0008;
const SUBSTEP = 1 / 240;
const KEYS = Object.keys(SPRINGS) as (keyof AvatarPose)[];

export class AvatarMotion {
  readonly pose: AvatarPose = { turn: 0, nod: 0, float: 0, roll: 0 };
  private speed: AvatarPose = { turn: 0, nod: 0, float: 0, roll: 0 };

  /** Moves it toward `target` by `dt` seconds; false once it is there and still. */
  step(dt: number, target: AvatarPose): boolean {
    const n = Math.max(1, Math.ceil(dt / SUBSTEP));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      for (const k of KEYS) {
        const [w, z] = SPRINGS[k];
        this.speed[k] += (w * w * (target[k] - this.pose[k]) - 2 * z * w * this.speed[k]) * h;
        this.pose[k] += this.speed[k] * h;
      }
    }
    const going = KEYS.some((k) => Math.abs(this.speed[k]) > STILL || Math.abs(target[k] - this.pose[k]) > STILL);
    if (!going) for (const k of KEYS) (this.pose[k] = target[k]), (this.speed[k] = 0);
    return going;
  }
}
