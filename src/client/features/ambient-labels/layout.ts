import * as THREE from 'three';
import { NAME_TAG_PX, PILL_HEIGHT, TASK_CARD_PX } from '../../world/scene-type';
import { placeName, placeCard, type Box } from '../label-layout/layout';
import { spriteBox } from '../label-layout/project';

/**
 * Pet thoughts and teammates' labels share the space left by staff labels and the HUD. A label with no room
 * is hidden for this frame only: the caller shows it again once the frame is drawn (see index.ts), so its
 * `visible` stays its owner's say. Gives back the labels it hid.
 */
export function placeAmbient(scene: THREE.Scene, camera: THREE.PerspectiveCamera, width: number, height: number, occupied: Box[], viewport: Box, staff: ReadonlySet<THREE.Object3D>): THREE.Sprite[] {
  const labels: THREE.Sprite[] = [];
  const hid: THREE.Sprite[] = [];
  const hide = (s: THREE.Sprite) => { s.visible = false; hid.push(s); };
  scene.traverse(obj => {
    const s = obj as THREE.Sprite;
    if (!s.isSprite || staff.has(s.parent!) || (typeof s.userData.text !== 'string' && !Array.isArray(s.userData.lines))) return;
    if (!s.visible) return;
    for (let p = s.parent; p; p = p.parent) if (!p.visible) return;
    labels.push(s);
  });
  // An NPC built with the worker model also has a card; show its name only if the card cannot fit.
  labels.sort((a, b) => Number(!!b.userData.textShare) - Number(!!a.userData.textShare));
  const cardOwners = new Set<THREE.Object3D>();
  for (const s of labels) {
    if (s.name === 'worker-name' && cardOwners.has(s.parent!)) { hide(s); continue; }
    s.center.copy((s.userData.ambientCenter ??= s.center.clone()) as THREE.Vector2);
    s.scale.copy((s.userData.ambientScale ??= s.scale.clone()) as THREE.Vector3);
    const original = spriteBox(s, camera, width, height);
    // Off screen, its owner is too: a name pinned to the edge would float over nobody.
    if (!original || original.x < 0 || original.x > width || original.y < 0 || original.y > height) {
      hide(s); continue;
    }
    const share = s.userData.textShare as { min: number; max: number } | undefined;
    if (share) {
      const grow = Math.max(1, TASK_CARD_PX.min / (original.height * share.min));
      const shrink = Math.min(1, TASK_CARD_PX.most / (original.height * share.max));
      s.scale.multiplyScalar(grow > 1 ? grow : shrink);
    } else {
      // NPC names follow staff sizes; a nearby pet's thought must stay as sharp as its name.
      const max = NAME_TAG_PX.most * PILL_HEIGHT;
      const min = s.name === 'worker-name' ? NAME_TAG_PX.min * PILL_HEIGHT : 0;
      s.scale.multiplyScalar(Math.min(max, Math.max(min, original.height)) / original.height);
    }
    const box = spriteBox(s, camera, width, height)!;
    const attached = s.name === 'worker-name' || !!share;
    const placed = attached ? placeName(box, occupied, viewport) : placeCard(box, occupied, viewport);
    if (placed) {
      s.center.x -= (placed.left - box.left) / box.width;
      s.center.y += (placed.top - box.top) / box.height;
      occupied.push(placed);
      if (share) cardOwners.add(s.parent!);
    }
    if (!placed) hide(s);
  }
  return hid;
}
