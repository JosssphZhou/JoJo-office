// How Courier moves: each frame his pose is worked out from what he's doing, how long he's been at it and
// how far his feet have gone, and put on the rig model.ts builds. No clips. Under everything he breathes,
// blinks and swings his parcel tag; standing he looks about; walking he rocks from foot to foot and lifts each one;
// he sits to eat, pulls gadgets out of his pocket to hold up, and flies on his flight kit. On top of
// any of those he can wave, and hold a cookie out to you. His face isn't the pose's: it says which
// expression and where his eyes look, and doraemon.ts tells his face (face.ts).

import * as THREE from 'three';
import { ACT_SECONDS, FLIGHT, type DoraemonDoing, type DoraemonGadget } from '../../../shared/doraemon';
import type { Expression } from './face';
import type { Rig } from './model';

/** What a pose can be: what he does on his own, sitting or asleep (for the lab and screenshots), and holding up a gadget from his pocket for you. */
export type Motion = DoraemonDoing | 'sit' | 'sleep' | 'pocket';

/** What he's doing this frame, for `pose`. */
export interface PoseState {
  doing: Motion;
  /** Seconds into it. */
  t: number;
  /** Seconds of the page's clock: what breathing and blinking go by. */
  clock: number;
  /** Steps taken (each foot is half of one), and how fast he's going against his walking pace (0 standing still). */
  steps: number;
  pace: number;
  gadget: DoraemonGadget;
  /** How far into a wave (0 to 1, 0 not waving), and into holding out a cookie to you. */
  wave: number;
  offer: number;
  /** Which way to turn his head (radians, + to his left), or null to leave it to what he's doing. */
  look: number | null;
}

/** What he holds and wears, which the pose shows and hides. */
export interface Props {
  food: THREE.Object3D;
  gadgets: Record<DoraemonGadget, THREE.Object3D>;
  hat: THREE.Object3D;
}

const smooth = (k: number) => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k));
/** 0 before `a`, up to 1 by `b`. */
const ramp = (t: number, a: number, b: number) => smooth((t - a) / (b - a));
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
/** A steady number from -1 to 1 for each whole `n`. */
const jitter = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return (s - Math.floor(s)) * 2 - 1;
};

/** Where he looks, standing about: a new way every couple of seconds, turning to it and holding. */
function lookAbout(clock: number): { yaw: number; pitch: number } {
  const n = Math.floor(clock / 2.3);
  const k = smooth((clock - n * 2.3) / 0.45);
  return { yaw: mix(jitter(n - 1) * 0.75, jitter(n) * 0.75, k), pitch: mix(jitter(n + 40) * 0.1, jitter(n + 41) * 0.1, k) };
}

const REST_ARM = 0.55;

/** What his face should do with the pose: an expression, and where his eyes look (see face.ts). */
export interface FaceCue {
  expr: Expression;
  x: number;
  y: number;
}

/** Puts the rig in `s`'s pose, and says what his face does with it. */
export function pose(rig: Rig, s: PoseState, props: Props): FaceCue {
  const { body, torso, head, arms, legs, tail } = rig;
  const { t, clock } = s;
  // Back to standing, then each pose changes what it needs.
  body.position.set(0, 0, 0);
  body.rotation.set(0, 0, 0);
  head.rotation.set(0, 0, 0);
  head.position.y = rig.headY;
  for (const [i, arm] of arms.entries()) arm.rotation.set(0, 0, (i === 0 ? -1 : 1) * REST_ARM);
  for (const leg of legs) {
    leg.rotation.set(0, 0, 0);
    leg.position.y = rig.hip;
  }
  tail.rotation.set(0, Math.sin(clock * 3.1) * 0.35, Math.sin(clock * 1.7) * 0.15);
  props.food.visible = false;
  for (const g of Object.values(props.gadgets)) g.visible = false;
  props.hat.visible = false;
  let face: Expression = 'smile';
  let eyes = { x: 0, y: 0 };

  // Breathing: his body a little fuller, and his head riding on it.
  const base = (torso.userData.base ??= torso.scale.clone()) as THREE.Vector3;
  const breath = Math.sin(clock * 1.9);
  torso.scale.set(base.x * (1 - breath * 0.006), base.y * (1 + breath * 0.014), base.z * (1 + breath * 0.008));
  head.position.y += breath * 0.004;

  switch (s.doing) {
    case 'walk': {
      walk(rig, s);
      break;
    }
    case 'stand': {
      const l = lookAbout(clock);
      head.rotation.y = l.yaw;
      head.rotation.x = l.pitch;
      // His eyes get there first.
      eyes = { x: Math.max(-1, Math.min(1, lookAbout(clock + 0.25).yaw / 0.75)), y: -l.pitch * 4 };
      head.rotation.z = Math.sin(clock * 0.37) * 0.05;
      // His weight going from one foot to the other.
      body.rotation.z = Math.sin(clock * 0.8) * 0.03;
      arms[0].rotation.x = Math.sin(clock * 0.8) * 0.08;
      arms[1].rotation.x = -Math.sin(clock * 0.8) * 0.08;
      break;
    }
    case 'sit':
    case 'eat': {
      // Down onto the floor at the start, up again at the end.
      const down = s.doing === 'sit' ? 1 : ramp(t, 0, 0.8) * (1 - ramp(t, ACT_SECONDS.eat - 0.8, ACT_SECONDS.eat));
      sitDown(rig, down);
      if (s.doing === 'sit' || down < 1) {
        head.rotation.y = Math.sin(clock * 0.45) * 0.35;
        arms[0].rotation.set(-0.5 * down, 0, -0.35);
        arms[1].rotation.set(-0.5 * down, 0, 0.35);
        break;
      }
      // A bite every couple of seconds: the hand comes up to the mouth and goes down again.
      const bite = Math.max(0, Math.sin((t - 0.8) * 2.6));
      arms[1].rotation.set(-1.25 - bite * 0.75, 0, 0.3 - bite * 0.75);
      arms[0].rotation.set(-0.4, 0, -0.35);
      head.rotation.x = bite * 0.08 - 0.05;
      head.rotation.y = (1 - bite) * Math.sin(clock * 0.5) * 0.25;
      body.rotation.z = Math.sin(clock * 0.9) * 0.025;
      legs[0].rotation.z = -Math.max(0, Math.sin(clock * 1.3)) * 0.12;
      legs[1].rotation.z = Math.max(0, Math.sin(clock * 1.3 + 2)) * 0.12;
      props.food.visible = true;
      // Eaten down as he goes.
      const left = 1 - Math.min(1, t / ACT_SECONDS.eat) * 0.6;
      props.food.scale.set(left, 1, left);
      face = bite > 0.3 ? 'eat' : 'smile';
      break;
    }
    case 'gadget': {
      face = showGadget(rig, s, props);
      break;
    }
    case 'fly': {
      face = fly(rig, s, props);
      break;
    }
    case 'sleep': {
      // On his back, his head on the floor, his belly going up and down.
      body.rotation.x = -Math.PI / 2;
      body.position.set(0, 0.35, 0.5);
      head.rotation.x = 0.12;
      for (const [i, arm] of arms.entries()) arm.rotation.set(0, 0, (i === 0 ? -1 : 1) * 1.1);
      legs[0].rotation.set(0.15, 0, -0.18);
      legs[1].rotation.set(0.15, 0, 0.18);
      body.position.y += Math.sin(t * 1.6) * 0.008;
      break;
    }
    case 'pocket': {
      // Reaches into the pocket and holds the gadget up high.
      const up = Math.min(1, t / 0.6);
      arms[1].rotation.set(mix(-0.9, 0.55, up), 0, mix(0.05, 1.86, up));
      arms[0].rotation.set(0, 0, -0.75);
      head.rotation.x = -0.18 * up;
      body.position.y = Math.abs(Math.sin(t * 4)) * 0.015 * (1 - up);
      props.gadgets.door.visible = true;
      upright(props.gadgets.door, arms[1]);
      if (up >= 1) face = 'laugh';
      break;
    }
  }

  // ---- What goes on top: holding a cookie out to you, waving, and turning to look -----------------
  if (s.offer > 0) {
    const k = ramp(s.offer, 0, 0.15) * (1 - ramp(s.offer, 0.82, 1));
    arms[1].rotation.set(mix(arms[1].rotation.x, -1.5, k), 0, mix(arms[1].rotation.z, -0.05, k));
    body.rotation.x = mix(body.rotation.x, 0.08, k);
    // The cookie is his until he lets go of it, three quarters of the way in.
    if (s.offer < 0.75) {
      props.food.visible = true;
      props.food.scale.set(1, 1, 1);
    } else if (s.doing !== 'eat') props.food.visible = false;
    if (k > 0.5) face = 'laugh';
  }
  if (s.wave > 0) {
    const k = ramp(s.wave, 0, 0.12) * (1 - ramp(s.wave, 0.85, 1));
    arms[1].rotation.set(mix(arms[1].rotation.x, 0.3, k), 0, mix(arms[1].rotation.z, 2.55 + Math.sin(clock * 10) * 0.32, k));
    head.rotation.z = mix(head.rotation.z, -0.12, k);
    if (s.doing === 'eat') props.food.visible = false;
    if (k > 0.5) face = 'laugh';
  }
  if (s.look !== null) {
    const yaw = Math.max(-1.1, Math.min(1.1, s.look));
    head.rotation.y = yaw * 0.75;
    head.rotation.x = Math.min(head.rotation.x, 0);
    // What the head doesn't turn, his eyes do.
    eyes = { x: Math.max(-1, Math.min(1, (s.look - yaw * 0.75) / 0.5 + yaw * 0.3)), y: 0.2 };
  }
  return { expr: face, x: eyes.x, y: eyes.y };
}

/** A step at a time, rocking onto the foot he's standing on, lifting the other as it swings through. */
function walk(rig: Rig, s: PoseState) {
  const { body, head, arms, legs, tail } = rig;
  const a = Math.min(1.2, s.pace);
  const p = s.steps * Math.PI;
  const swing = Math.sin(p);
  legs[0].rotation.x = swing * 0.55 * a;
  legs[1].rotation.x = -swing * 0.55 * a;
  // The leg swinging forward comes up off the floor.
  legs[0].position.y = rig.hip + Math.max(0, -Math.cos(p)) * 0.055 * a;
  legs[1].position.y = rig.hip + Math.max(0, Math.cos(p)) * 0.055 * a;
  arms[0].rotation.x = -swing * 0.55 * a;
  arms[1].rotation.x = swing * 0.55 * a;
  // Side to side over the foot that's down, up as the feet pass, and leaning into it a little.
  body.rotation.z = Math.cos(p) * 0.09 * a;
  body.position.x = Math.cos(p) * 0.018 * a;
  body.position.y = Math.abs(Math.sin(p)) * 0.028 * a;
  body.rotation.x = 0.05 * a;
  head.rotation.z = -Math.cos(p) * 0.05 * a;
  head.rotation.y = Math.sin(s.clock * 0.7) * 0.18;
  tail.rotation.y = Math.cos(p) * 0.45;
}

/** Sat down on the floor, his legs straight out in front, `k` of the way down. */
function sitDown(rig: Rig, k: number) {
  rig.body.position.y = -(rig.hip - 0.06) * k;
  for (const leg of rig.legs) leg.rotation.x = (-Math.PI / 2 + 0.15) * k;
}

/** Turns `thing`, held in the hand at the end of `arm`, the right way up whatever the arm is doing. */
function upright(thing: THREE.Object3D, arm: THREE.Object3D) {
  thing.quaternion.copy(arm.quaternion).invert();
}

/** Into the pocket, out with a gadget held high and a hop or two, and back in. */
function showGadget(rig: Rig, s: PoseState, props: Props): Expression {
  const { arms, head, body } = rig;
  const t = s.t;
  const into = ramp(t, 0, 0.5) * (1 - ramp(t, 1, 1.6));
  const up = ramp(t, 1, 1.7) * (1 - ramp(t, 5.6, 6.4));
  const back = ramp(t, 5.9, 6.4) * (1 - ramp(t, 6.8, 7.4));
  const rummage = Math.sin(t * 14) * 0.12 * into;
  const pocket = Math.max(into, back);
  // Up is a turn about z (the arm's own sideways swing), out past his big head; once it's up, + x brings it forward.
  arms[1].rotation.set(mix(mix(0, -0.95, pocket) + rummage, 0.55, up), 0, mix(mix(REST_ARM, 0.05, pocket), 1.86, up));
  arms[0].rotation.set(0, 0, mix(-REST_ARM, -1.25, up));
  head.rotation.x = mix(0, 0.3, pocket) + mix(0, -0.22, up);
  body.rotation.x = 0.08 * pocket;
  const hops = up > 0.95 ? Math.abs(Math.sin((t - 1.7) * Math.PI * 1.2)) : 0;
  body.position.y = t < 4.2 ? hops * 0.06 : 0;
  const g = props.gadgets[s.gadget];
  g.visible = t > 1.05 && t < 6.25;
  upright(g, arms[1]);
  return up > 0.6 ? 'laugh' : 'smile';
}

/** The flight kit: on with a pat on the head, up and about with his legs dangling, down and off again. */
function fly(rig: Rig, s: PoseState, props: Props): Expression {
  const { arms, legs, body, head } = rig;
  const t = s.t;
  const end = ACT_SECONDS.fly;
  const air = ramp(t, FLIGHT.on, FLIGHT.on + FLIGHT.rise) * (1 - ramp(t, end - FLIGHT.off - FLIGHT.down, end - FLIGHT.off));
  // A hand up to his head to put it on, and again at the end to take it off.
  const pat = ramp(t, 0.1, 0.5) * (1 - ramp(t, 0.9, 1.2)) + ramp(t, end - FLIGHT.off, end - FLIGHT.off + 0.4) * (1 - ramp(t, end - 0.4, end));
  props.hat.visible = t > 0.45 && t < end - 0.55;
  const blades = props.hat.getObjectByName('blades');
  if (blades) blades.rotation.y = s.clock * (6 + air * 30);
  arms[1].rotation.set(-2.2 * pat, 0, mix(REST_ARM, 1.5, pat));
  const flap = Math.sin(s.clock * 5) * 0.12;
  arms[0].rotation.z = mix(-REST_ARM, -1.25 + flap, air);
  arms[1].rotation.z = mix(arms[1].rotation.z, 1.25 - flap, air);
  // Legs hanging and kicking a little, leaning into where he's going.
  legs[0].rotation.x = mix(0, 0.25 + Math.sin(s.clock * 3) * 0.25, air);
  legs[1].rotation.x = mix(0, 0.25 - Math.sin(s.clock * 3) * 0.25, air);
  body.rotation.x = 0.16 * air;
  head.rotation.x = -0.12 * air;
  return air > 0.5 ? 'laugh' : 'smile';
}
