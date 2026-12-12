import * as THREE from 'three';
import type { PersonRig } from '../../world/character/rig';
import { BARS, SADDLE, pedalContact } from './bike';
import { HIPS } from '../../world/character/rig';

const DOWN = new THREE.Vector3(0, -1, 0);
const hand = new THREE.Vector3(), foot = new THREE.Vector3();
const rotation = new THREE.Quaternion();

/** Release the ride-only reach before Person updates its ordinary walk/sitting pose. */
export function releaseRide(rig: PersonRig) {
  for (const limb of [rig.armL, rig.armR, rig.legL, rig.legR]) limb.scale.setScalar(1);
  rig.legL.position.x = -0.12;
  rig.legR.position.x = 0.12;
  for (const leg of [rig.legL, rig.legR]) for (const child of leg.children) if (child instanceof THREE.Group) child.scale.z = child.scale.y = 1;
}

/** Hands grip the authored hoods and the king's existing articulated legs put each boot on its pedal. */
export function fitRide(rig: PersonRig, crank: number, k: number) {
  const lean = 0.65 * k;
  rig.body.rotation.x = lean;
  // Lean around the hips, keeping them on the saddle rather than pushing them out over the top tube.
  rig.body.position.y += HIPS * (1 - Math.cos(lean));
  rig.body.position.z = -HIPS * Math.sin(lean);
  rig.head.rotation.x = -0.45 * k;
  rig.root.updateMatrixWorld(true);
  for (const [arm, side] of [[rig.armL, -1], [rig.armR, 1]] as const) {
    hand.set(side * BARS.width, BARS.y, BARS.x - SADDLE.x);
    rig.root.localToWorld(hand); rig.body.worldToLocal(hand);
    hand.sub(arm.position);
    rotation.setFromUnitVectors(DOWN, hand.clone().normalize());
    arm.quaternion.slerp(rotation, k);
    arm.scale.y = THREE.MathUtils.lerp(1, hand.length() / 0.38, k);
  }
  for (const [leg, index] of [[rig.legL, 0], [rig.legR, 1]] as const) {
    foot.copy(pedalContact(index, crank));
    rig.root.localToWorld(foot); rig.body.worldToLocal(foot);
    foot.sub(leg.position);
    // KingLegs' public rig contains the existing thigh and knee groups, updated by Person before this.
    const [upper, knee] = leg.children.filter(o => o instanceof THREE.Group);
    if (upper && knee) {
      const thigh = 0.4, shin = 0.36;
      const d = Math.hypot(foot.y, foot.z);
      const bend = Math.acos(THREE.MathUtils.clamp((thigh * thigh + d * d - shin * shin) / (2 * thigh * d), -1, 1));
      const hip = Math.atan2(-foot.z, -foot.y) - bend;
      const kneeY = -Math.cos(hip) * thigh, kneeZ = -Math.sin(hip) * thigh;
      const lower = Math.atan2(-(foot.z - kneeZ), -(foot.y - kneeY));
      leg.rotation.set(THREE.MathUtils.lerp(leg.rotation.x, hip, k), 0, 0);
      // The author's pedals differ slightly across the frame; keep the sole centered over each one.
      leg.position.x = THREE.MathUtils.lerp(leg.position.x, foot.x + leg.position.x, k);
      upper.scale.y = THREE.MathUtils.lerp(upper.scale.y, thigh, k);
      knee.position.y = THREE.MathUtils.lerp(knee.position.y, -thigh, k);
      knee.rotation.x = THREE.MathUtils.lerp(knee.rotation.x, lower - hip, k);
      knee.scale.y = THREE.MathUtils.lerp(1, shin / 0.31, k);
    } else {
      rotation.setFromUnitVectors(DOWN, foot.clone().normalize());
      leg.quaternion.slerp(rotation, k);
      leg.scale.y = THREE.MathUtils.lerp(1, foot.length() / 0.37, k);
    }
  }
  const scepter = rig.root.getObjectByName('king_scepter');
  if (scepter) scepter.visible = false;
}
