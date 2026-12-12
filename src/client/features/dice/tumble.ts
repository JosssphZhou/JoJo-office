import * as THREE from 'three';
import { DICE_ROLL_MS, DICE_TABLE, type DiceFaces } from '../../../shared/dice';
import { mulberry32 } from '../../../shared/rng';
import { DIE_SIZE, FACE_OUT } from './world';

// How a throw of the lobby's dice goes, worked out from the office's seed for it (see dice.rolled), so every page
// tumbles them the same way: each die drops onto the table from the thrower's side, bounces lower each time,
// spins slower and slower, and settles flat with its face up, by the time DICE_ROLL_MS is out.

/** One die's way through the throw. */
interface DiePath {
  from: THREE.Vector3;
  to: THREE.Vector3;
  /** Its bounces after the drop: when each starts (s), how long it is in the air, and how high it goes. */
  bounces: { at: number; len: number; height: number }[];
  /** How long the first drop takes, and how high it starts over the table. */
  drop: number;
  dropHeight: number;
  start: THREE.Quaternion;
  axis: THREE.Vector3;
  /** How fast it spins at first (radians a second); it slows from there. */
  spin: number;
  /** How it lies once it has landed: the face it landed on up, turned some way round. */
  rest: THREE.Quaternion;
}

export interface Tumble {
  dice: [DiePath, DiePath];
  /** When the dice hit the table (seconds into the throw), for the clatter. */
  hits: number[];
}

const UP = new THREE.Vector3(0, 1, 0);
/** How long a throw takes (s), and when the dice stop moving across the table and start settling flat. */
const ROLL = DICE_ROLL_MS / 1000;
const SLIDE = 1.6;
const SETTLE = [1.15, 1.85] as const;
/** How high a die's middle is lying on the table. */
const REST_Y = DICE_TABLE.height + DIE_SIZE / 2;
/** How fast the spin dies away. */
const DRAG = 2.2;

/** The throw with `seed` by someone standing `from` the table's middle (radians, 0 = +z), landing on `faces`. */
export function plan(seed: number, faces: DiceFaces, from: number): Tumble {
  const rng = mulberry32(seed);
  // Across the table from the thrower's side, give or take a little.
  const around = from + Math.PI + (rng() - 0.5) * 0.7;
  const way = new THREE.Vector3(Math.sin(around), 0, Math.cos(around));
  const across = new THREE.Vector3(way.z, 0, -way.x);
  const middle = new THREE.Vector3(DICE_TABLE.x, 0, DICE_TABLE.z);
  const hits: number[] = [];
  const dice = faces.map((face, i): DiePath => {
    const side = i === 0 ? -1 : 1;
    const from = middle.clone().addScaledVector(way, -0.5).addScaledVector(across, side * 0.08);
    const to = middle.clone().addScaledVector(way, 0.05 + rng() * 0.12).addScaledVector(across, side * (0.1 + rng() * 0.04));
    from.y = to.y = REST_Y;
    // Each die a little livelier or duller than the other, so they don't clatter in step.
    const pep = 0.88 + rng() * 0.24;
    const drop = 0.26 * pep;
    const bounces: DiePath['bounces'] = [];
    let at = drop;
    hits.push(at);
    for (let k = 0; k < 4; k++) {
      const len = 0.42 * pep * 0.62 ** k;
      bounces.push({ at, len, height: 0.16 * pep * 0.5 ** k });
      at += len;
      hits.push(at);
    }
    const start = new THREE.Quaternion().setFromEuler(new THREE.Euler(rng() * Math.PI * 2, rng() * Math.PI * 2, rng() * Math.PI * 2));
    const axis = new THREE.Vector3().crossVectors(UP, way).addScaledVector(UP, rng() - 0.5).addScaledVector(way, (rng() - 0.5) * 0.6).normalize();
    const rest = new THREE.Quaternion().setFromAxisAngle(UP, rng() * Math.PI * 2).multiply(new THREE.Quaternion().setFromUnitVectors(FACE_OUT[face], UP));
    return { from, to, bounces, drop, dropHeight: 0.3 * pep, start, axis, spin: 17 * pep, rest };
  }) as [DiePath, DiePath];
  return { dice, hits: hits.sort((a, b) => a - b) };
}

const ease = (s: number) => 1 - (1 - s) ** 3;
const smooth = (a: number, b: number, s: number) => {
  const x = Math.min(1, Math.max(0, (s - a) / (b - a)));
  return x * x * (3 - 2 * x);
};
const spun = new THREE.Quaternion();

/** Where die `i` of `t` is `s` seconds into the throw, and how it's turned: put on `out`. Lying still from ROLL on. */
export function pose(t: Tumble, i: number, s: number, out: THREE.Object3D) {
  const d = t.dice[i];
  if (s >= ROLL) {
    out.position.copy(d.to);
    out.quaternion.copy(d.rest);
    return;
  }
  out.position.lerpVectors(d.from, d.to, ease(Math.min(1, s / SLIDE)));
  let lift = 0;
  if (s < d.drop) lift = d.dropHeight * (1 - (s / d.drop) ** 2);
  else {
    const b = d.bounces.find((x) => s >= x.at && s < x.at + x.len);
    if (b) {
      const u = (s - b.at) / b.len;
      lift = b.height * 4 * u * (1 - u);
    }
  }
  out.position.y = REST_Y + lift;
  spun.setFromAxisAngle(d.axis, (d.spin * (1 - Math.exp(-DRAG * s))) / DRAG).multiply(d.start);
  out.quaternion.copy(spun).slerp(d.rest, smooth(SETTLE[0], SETTLE[1], s));
}
