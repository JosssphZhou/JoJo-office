import * as THREE from 'three';
import { HIPS, type PersonRig } from './rig';
import type { SeatSurface } from './seat-surface';

/** Recline around the hips against the measured back plane, leaving the legs on the cushion. */
export function reclineKing(rig: PersonRig, fit: SeatSurface | null, sit: number, skirt: THREE.Group | null, scepter: THREE.Group | null) {
  if (!fit?.recline || !sit) return;
  const { angle, point } = fit.recline;
  const tilt = -angle * sit;
  const clearance = .18;
  // The cape's outer surface is about .36 behind the spine in the king's own frame.
  const hipZ = point[2] + Math.tan(angle) * (point[1] - fit.height - clearance) + .36 / Math.cos(angle);
  rig.body.rotation.x = tilt;
  rig.body.position.y = (fit.height + clearance - HIPS * Math.cos(tilt)) * sit;
  rig.body.position.z = (hipZ - HIPS * Math.sin(tilt)) * sit;
  for (const leg of [rig.legL, rig.legR]) leg.rotation.x -= tilt;

  // Clothes over the lap stay horizontal while the upper body and cape follow the backrest.
  const unlean = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -tilt);
  const hipLocal = (v: THREE.Vector3) => {
    v.y -= HIPS; v.applyQuaternion(unlean); v.y += HIPS; return v;
  };
  if (skirt) {
    skirt.rotation.x = -tilt;
    skirt.position.copy(hipLocal(new THREE.Vector3(0, .56, 0))).sub(rig.torso.position);
  }
  if (scepter) {
    rig.armL.updateMatrix();
    scepter.position.copy(hipLocal(new THREE.Vector3(.1, HIPS + .2, .38)))
      .applyMatrix4(rig.armL.matrix.clone().invert());
    scepter.quaternion.copy(rig.armL.quaternion).invert().multiply(unlean)
      .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2));
  }
}
