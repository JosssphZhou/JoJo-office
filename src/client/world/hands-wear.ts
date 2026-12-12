import * as THREE from 'three';

// Your first-person hands wear what your character wears: the sleeves, cuffs and hands hung on its
// arms (whatever's marked worn, see character/rig.ts), copied over into the hands' own small scene
// (see hands.ts) with the same materials, so a new shirt colour or skin tone shows on both at once.

/** Where the hand is, down a person's arm from the shoulder (see Person's constructor). */
const HAND = -0.38;
/**
 * Above this, up the arm from the cuff, the sleeve is drawn out longer, so it runs back past the
 * bottom of your view rather than stopping short in the middle of it. Every cuff sits below it.
 */
const CUT = -0.24;
const STRETCH = 2.5;
/** How much smaller your hands are drawn than your character's, as close to your eyes as they are. */
export const WEAR_SCALE = 0.62;

/**
 * From down a person's arm to the hands' camera space: the hand at the origin, the arm running back
 * toward you (+z), and the front of the arm (where the thumb is) up, as when it's held out in front.
 */
const FRAME = new THREE.Matrix4()
  .makeScale(WEAR_SCALE, WEAR_SCALE, WEAR_SCALE)
  .multiply(new THREE.Matrix4().makeRotationY(Math.PI))
  .multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2))
  .multiply(new THREE.Matrix4().makeTranslation(0, -HAND, 0));

const rel = new THREE.Matrix4();
const mid = new THREE.Vector3();
const HAND_AT = new THREE.Vector3(0, HAND, 0);

/**
 * What's worn on `arm` (a person's arm pivot), but not what it holds (`held`, the scepter): one
 * group to hang on a first-person arm, and the hand's own material (a mitten's, say) for a thumb or
 * finger that comes out of it. Its geometry is its own (dispose it); its materials are the person's.
 */
export function dressArm(arm: THREE.Object3D, held: THREE.Object3D | null): { group: THREE.Group; hand: THREE.Material | null } {
  const group = new THREE.Group();
  let hand: THREE.Material | null = null;
  arm.updateWorldMatrix(true, true);
  const inverse = arm.matrixWorld.clone().invert();
  for (const part of arm.children) {
    if (!part.userData.wear || part === held) continue;
    part.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || !o.visible) return;
      const geo = (o.geometry as THREE.BufferGeometry).clone().applyMatrix4(rel.multiplyMatrices(inverse, o.matrixWorld));
      geo.deleteAttribute('outlineNormal');
      // Whatever's round where the hand is, last on top (a mitten over the hand), is the hand.
      geo.computeBoundingBox();
      if (!Array.isArray(o.material) && geo.boundingBox!.getCenter(mid).distanceTo(HAND_AT) < 0.03) hand = o.material;
      const pos = geo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const y = pos.getY(i);
        if (y > CUT) pos.setY(i, CUT + (y - CUT) * STRETCH);
      }
      geo.applyMatrix4(FRAME);
      geo.computeBoundingSphere();
      const m = new THREE.Mesh(geo, o.material);
      m.name = o.name;
      if (o.userData.outline === false) m.userData.outline = false;
      group.add(m);
    });
  }
  return { group, hand };
}

/** A copy of what `arm` holds (`held`, its pivot at the grip), at the hands' size; its geometry is its own. */
export function holdCopy(held: THREE.Object3D): THREE.Group {
  const group = new THREE.Group();
  held.updateWorldMatrix(true, true);
  const inverse = held.matrixWorld.clone().invert();
  held.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const geo = (o.geometry as THREE.BufferGeometry).clone().applyMatrix4(rel.multiplyMatrices(inverse, o.matrixWorld));
    geo.deleteAttribute('outlineNormal');
    const m = new THREE.Mesh(geo, o.material);
    if (o.userData.outline === false) m.userData.outline = false;
    group.add(m);
  });
  group.scale.setScalar(WEAR_SCALE);
  return group;
}

/** Throws away what dressArm or holdCopy made (its geometry; the materials stay the person's). */
export function undressCopy(o: THREE.Object3D) {
  o.removeFromParent();
  o.traverse((m) => (m as THREE.Mesh).geometry?.dispose());
}
