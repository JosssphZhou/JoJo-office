import * as THREE from 'three';
import type { Ctx } from '../../core/context';
import type { Parts } from '../../core/parts';
import { OVERVIEW } from '../overview';

/** How much higher a bubble floats than the tag, in the pet's own size, in the overview. */
const BUBBLE_LIFT = 0.3;

/** How much bigger than life each pet is drawn in the overview, to be seen and told apart from that far up (the labels over everyone's heads get the same treatment there). */
const OVERVIEW_SCALE = { dog: 1.6, cat: 1.25 };

/** How much higher (in the pet's own size) its tag and bubbles float in the overview, which looks down at them: so they sit over the pet's head, not on its back. */
const LIFT = { dog: 0.45, cat: 0.85 };

/** How much bigger the overview makes the labels over heads (LABEL_SCALE in features/overview/index.ts): theirs match. */
const LABEL_SCALE = 1.7;

export type PetsParts = Pick<Parts, 'dog' | 'cat'>;

/**
 * The pets in the overview. The camera is fixed high above the room, and a 0.6 meter dog or cat would be
 * a speck there, so both are drawn bigger. Their name tags and bubbles are children of them, and so grow
 * with them; the overview's own relabelling (it scales every sprite up) is told to leave them alone, and
 * each one is sized so that, grown with its pet, it comes out as big as the labels over the workers.
 */
export function installPets(ctx: Ctx, parts: PetsParts) {
  if (!OVERVIEW) return;
  const pets: [THREE.Object3D, number, number][] = [
    [parts.dog.root, OVERVIEW_SCALE.dog, LIFT.dog],
    [parts.cat.root, OVERVIEW_SCALE.cat, LIFT.cat],
  ];
  for (const [root, scale] of pets) root.scale.setScalar(scale);
  // After the pets' own update, which is where their tags and bubbles are made.
  ctx.ticks.add('others', () => {
    for (const [root, scale, lift] of pets) {
      for (const child of root.children) {
        if (!(child as THREE.Sprite).isSprite || child.userData.fixedScale) continue;
        // A new tag or bubble: its size, with the pet's growth, comes to what everyone's label is.
        child.userData.fixedScale = true;
        child.scale.multiplyScalar(LABEL_SCALE / scale);
      }
      // The pet puts its tag and bubbles at their height every frame, before this runs.
      // A bubble (it has its text on it) goes a little higher still, so the tag under it can be read.
      for (const child of root.children) if ((child as THREE.Sprite).isSprite) child.position.y += lift + (child.userData.text ? BUBBLE_LIFT : 0);
    }
  });
}
