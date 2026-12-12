import type * as THREE from 'three';
import type { WorkerRig } from './rig';

/** Where a worker climbs up to dance, in the frame of the seat it sits in (see DeskView.stage). */
export interface Stage {
  pos: THREE.Vector3;
  /** Which way it faces up there, turned from the way it faces in its seat. */
  yaw: number;
  /** A routed trip to a floor celebration spot, and back into the seat. */
  path?: THREE.Vector3[];
  approachSeconds?: number;
}

/** Seconds a beat: a quick 140 to the minute. */
const BEAT = 60 / 140;
/** A dance's parts, in seconds: the hop up on to the desk, eight beats of moves, the hop back down. */
export const DANCE = { up: 0.5, moves: 8 * BEAT, down: 0.5 } as const;

export function danceTiming(stage: Stage): { up: number; moves: number; down: number } {
  if (!stage.path) return DANCE;
  const distance = stage.path.reduce((n, p, i, path) => n + (i ? p.distanceTo(path[i - 1]) : 0), 0);
  const seconds = stage.approachSeconds ?? Math.max(0.5, distance / 3.6);
  return { up: seconds, moves: DANCE.moves, down: seconds };
}

function walkPath(rig: WorkerRig, path: THREE.Vector3[], progress: number, returning: boolean, t: number): number {
  const lengths = path.slice(1).map((p, i) => p.distanceTo(path[i]));
  let left = progress * lengths.reduce((a, b) => a + b, 0);
  for (let i = 0; i < lengths.length; i++) {
    if (left > lengths[i] && i < lengths.length - 1) { left -= lengths[i]; continue; }
    const a = path[i], b = path[i + 1];
    rig.root.position.copy(a).lerp(b, lengths[i] ? Math.min(1, left / lengths[i]) : 1);
    rig.root.rotation.y = Math.atan2(b.x - a.x, b.z - a.z) + (returning ? Math.PI : 0);
    break;
  }
  const step = Math.sin(t * 12);
  rig.body.position.set(0, Math.abs(step) * 0.06, 0);
  rig.body.rotation.set(0, 0, step * 0.04);
  rig.body.scale.setScalar(1);
  rig.armL.rotation.set(step * 0.5, 0, 0);
  rig.armR.rotation.set(-step * 0.5, 0, 0);
  rig.feet.forEach((f, i) => { f.position.y = 0.2 + Math.max(0, i ? -step : step) * 0.08; f.position.z = 0.05; });
  for (const prop of rig.props) prop.visible = false;
  return 0;
}
/** How high a hop between the seat and the desk goes, over the straight line. */
const HOP = 0.5;

/** A dance under way (see the Worker's `dancing`). */
export interface Dancing {
  stage: Stage;
  t: number;
}

/**
 * The dance, `d.t` seconds in: hopping up from the seat, the moves up on the stage, and back down,
 * its light flashing like a disco ball. Returns how high it is off the stage, for what floats over it.
 */
export function groove(rig: WorkerRig, d: Dancing, dt: number, t: number): number {
  const { up, moves, down } = danceTiming(d.stage);
  if (d.stage.path && (d.t < up || d.t > up + moves)) {
    const returning = d.t > up;
    return walkPath(rig, d.stage.path, returning ? 1 - (d.t - up - moves) / down : d.t / up, returning, t);
  }
  // Between the seat (0) and the stage (1), with a hop's arc over the line between them.
  let on = 1;
  let arc = 0;
  if (d.t < up || d.t > up + moves) {
    const u = d.t < up ? d.t / up : 1 - (d.t - up - moves) / down;
    on = u;
    arc = 4 * HOP * u * (1 - u);
  }
  const { pos, yaw } = d.stage;
  const e = on * on * (3 - 2 * on);
  rig.root.position.set(pos.x * e, pos.y * on + arc, pos.z * e);
  rig.root.rotation.y = yaw * e;

  // Arms and the body's sway head for these, so one move runs into the next.
  let armX = [-2.6, -2.6];
  let armZ = [0, 0];
  let lift = 0;
  let sway = 0;
  let twist = 0;
  let step = 0;
  const beat = on < 1 ? -1 : (d.t - up) / BEAT;
  if (beat >= 0 && beat < 4) {
    // Groove: a bounce on every beat, swaying side to side, raising the roof one arm at a time.
    const s = Math.sin(beat * Math.PI);
    const c = Math.cos(beat * Math.PI);
    lift = Math.abs(s) * 0.12;
    sway = s * 0.22;
    twist = s * 0.3;
    step = s;
    armX = [-1.6 - c * 1.2, -1.6 + c * 1.2];
    armZ = [-0.35, 0.35];
  } else if (beat >= 4 && beat < 6) {
    // A twirl on the spot, arms out wide.
    const u = (beat - 4) / 2;
    twist = u * u * (3 - 2 * u) * Math.PI * 2;
    lift = Math.sin(u * Math.PI) * 0.18;
    armX = [-0.3, -0.3];
    armZ = [-1.35, 1.35];
  } else if (beat >= 6) {
    // Two big jumps, arms up.
    lift = Math.abs(Math.sin((beat - 6) * Math.PI)) * 0.45;
    armZ = [-0.3, 0.3];
  }
  // Whatever it was acting out waits: shoulders back in place, eyes ahead, the papers and globe put away.
  rig.armL.position.set(-0.3, 0.55, 0.05);
  rig.armR.position.set(0.3, 0.55, 0.05);
  for (const p of rig.pupils) p.position.y = 0.7;
  for (const prop of rig.props) prop.visible = false;
  const k = 1 - Math.exp(-dt * 18);
  [rig.armL, rig.armR].forEach((a, i) => {
    a.rotation.x += (armX[i] - a.rotation.x) * k;
    a.rotation.z += (armZ[i] - a.rotation.z) * k;
  });
  rig.body.position.set(sway * 0.3, lift, 0);
  rig.body.rotation.set(0, twist, sway);
  // Squashed a little as it lands.
  const squash = beat >= 0 && lift < 0.03 ? 1 - (0.03 - lift) * 3 : 1;
  rig.body.scale.set(2 - squash, squash, 2 - squash);
  rig.feet.forEach((f, i) => {
    f.position.y = 0.2 + Math.max(0, i ? -step : step) * 0.07;
    f.position.z = 0.05;
  });
  // Its light flashes through the colors like a disco ball.
  rig.bulb.color.setHSL((t * 1.3) % 1, 1, 0.5);
  rig.bulb.emissive.copy(rig.bulb.color).multiplyScalar(0.5);
  rig.bulbMesh.scale.setScalar(1 + Math.abs(Math.sin(t * 12)) * 0.3);
  return lift;
}
