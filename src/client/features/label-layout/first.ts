import * as THREE from 'three';
import { tr } from '../../i18n';
import { disposeSprite, textSprite } from '../../world/toon';
import { spriteBox } from './project';

/** How tall the badge comes out on the screen (CSS px), and the gap over the label it sits on. */
const BADGE_PX = 26;
const GAP_PX = 4;

/**
 * "Answer me first" over the label of the one worker to answer first, when several have their hands up
 * and the office asks (see server/waiting-first/). It sits on whichever of the worker's labels is shown.
 */
export function firstBadge() {
  let sprite: THREE.Sprite | undefined;
  const make = () => {
    const text = tr('Answer me first');
    if (sprite?.userData.text === text) return sprite;
    if (sprite) {
      sprite.removeFromParent();
      disposeSprite(sprite);
    }
    sprite = textSprite(text, { bg: 'warning', size: 36 });
    sprite.name = 'attached-first';
    sprite.userData.fixedScale = true;
    sprite.userData.base = sprite.scale.clone();
    sprite.material.depthTest = true;
    sprite.center.set(0.5, 0);
    return sprite;
  };
  /** Over `label` (a sprite on `root`), or nowhere. */
  return (on: { root: THREE.Object3D; label: THREE.Sprite } | undefined, camera: THREE.PerspectiveCamera, width: number, height: number) => {
    if (!on) {
      if (sprite) sprite.visible = false;
      return;
    }
    const s = make();
    if (s.parent !== on.root) on.root.add(s);
    const { label } = on;
    const box = spriteBox(label, camera, width, height);
    if (!box) return void (s.visible = false);
    const top = label.position.y + label.scale.y * (1 - label.center.y);
    s.position.set(label.position.x, top + (label.scale.y / box.height) * GAP_PX, label.position.z);
    s.scale.copy(s.userData.base);
    const own = spriteBox(s, camera, width, height);
    if (!own) return void (s.visible = false);
    s.scale.multiplyScalar(BADGE_PX / own.height);
    // Centred over the label even when it has stepped aside (label-layout/policy.ts).
    s.center.x = 0.5 - ((0.5 - label.center.x) * box.width) / (own.width * BADGE_PX / own.height);
    s.visible = true;
  };
}
