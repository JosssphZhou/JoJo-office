import * as THREE from 'three';
import type { PersonRig } from '../../world/character/rig';
import { fitRide } from './ride-pose';

// How the boss's figure holds itself while away (see actor.ts and show.ts), posed over whatever the
// Person's own update just did, as an emote is (world/character/person-emote.ts). Forward is +z, so the
// character's right arm (the one with the cigarette) is armL, on -x. A positive x turn of the body leans
// it forward; a negative x turn of an arm or a leg swings it forward.

const lerp = THREE.MathUtils.lerp;
const set = (o: THREE.Object3D, x: number, z: number, k: number) => {
  o.rotation.x = lerp(o.rotation.x, x, k);
  o.rotation.z = lerp(o.rotation.z, z, k);
};

/** On the bike, `k` of the way on: hands on the hoods, leaning over the bars, feet going round with the cranks at `crank` radians. */
export function poseRide(rig: PersonRig, crank: number, k: number) {
  fitRide(rig, crank, k);
}

/**
 * At the balcony railing, `k` of the way: standing easy behind it, the left arm hanging loose, weight on
 * one leg, chin up, looking out. Only a touch forward: the chibi head is big enough that a real lean puts
 * it through the handrail. The cigarette hand is the Person's own.
 */
export function poseLean(rig: PersonRig, k: number, t: number) {
  set(rig.armR, -0.1, 0.3, k);
  rig.legL.rotation.x = lerp(rig.legL.rotation.x, 0.06, k);
  rig.legR.rotation.x = lerp(rig.legR.rotation.x, -0.04, k);
  rig.body.rotation.x += 0.06 * k;
  rig.body.rotation.z += (0.03 + Math.sin(t * 0.7) * 0.02) * k;
  rig.head.rotation.x -= 0.16 * k;
}

/**
 * Asleep, `k` of the way, breathing slowly: slumped over the desk with their head on their folded arms
 * when they're sitting, or nodding off on their feet, head down, swaying a little.
 */
export function poseSleep(rig: PersonRig, k: number, t: number, seated: boolean) {
  const breath = Math.sin(t * 1.6);
  if (seated) {
    set(rig.armL, -1.55, 0.62, k);
    set(rig.armR, -1.55, -0.62, k);
    rig.body.rotation.x += (0.82 + breath * 0.025) * k;
    rig.head.rotation.x += 0.3 * k;
    rig.head.rotation.z += 0.32 * k;
  } else {
    rig.body.rotation.x += 0.1 * k;
    rig.body.rotation.z += Math.sin(t * 0.8) * 0.04 * k;
    rig.head.rotation.x += (0.55 + breath * 0.04) * k;
  }
  rig.body.position.y += breath * 0.008 * k;
}

/** How long a stretch on waking takes (s). */
export const STRETCH_TIME = 1.8;

/** Waking up, `u` seconds in: arms up over the head and out, a lean back, and down again. */
export function poseStretch(rig: PersonRig, u: number, seated: boolean) {
  const e = Math.sin(Math.PI * THREE.MathUtils.clamp(u / STRETCH_TIME, 0, 1));
  set(rig.armL, -0.25, -2.85, e);
  set(rig.armR, -0.25, 2.85, e);
  rig.body.rotation.x -= (seated ? 0.12 : 0.18) * e;
  rig.head.rotation.x -= 0.35 * e;
}

/** How long putting the cigarette out on the railing takes (s), before they turn round. */
export const STUB_TIME = 1.1;

/** Putting it out, `u` seconds in: the cigarette hand out to the rail, a couple of grinds, and back, standing up straight: a nod or a lean puts the crown over the rail. */
export function poseStub(rig: PersonRig, u: number) {
  const e = Math.sin(Math.PI * THREE.MathUtils.clamp(u / STUB_TIME, 0, 1));
  set(rig.armL, -1.45 + Math.sin(u * 18) * 0.06 * e, 0.35, e);
  rig.body.rotation.x += 0.02 * e;
  rig.head.rotation.x += 0.04 * e;
}
