import * as THREE from 'three';
import { cardSprite, textSprite, disposeSprite } from '../../world/toon';
import type { WorkerInfo } from '../../../shared/protocol';
import type { IconName } from '../../ui/kit/icons';
import { labelCopy, labelDetails } from './content';
import { spriteBox } from './project';

const ICON: Record<string, IconName> = { working:'keyboard', needs_input:'hand', done:'circle-check', starting:'hourglass', idle:'message-square', offline:'moon', exited:'moon' };
export function makeLabels(w: WorkerInfo) {
  const copy = labelCopy(w);
  const icon = ICON[w.status] ?? 'message-square';
  const bg = w.status === 'needs_input' ? 'alert' : w.status === 'done' ? 'success' : 'surface';
  const sprites = {
    icon: textSprite('', { icon, bg, size:36 }),
    name: textSprite(copy.name, { icon, bg, size:36 }),
    card: cardSprite({ chip:{text:`${copy.name}  ${copy.status}`,bg,icon},title:copy.sentence,titleLines:2,body:copy.sentence ? labelDetails(w) : '',bodyLines:4,maxWidth:420,bg:'surface' }),
  };
  for (const [level, s] of Object.entries(sprites)) {
    s.name = `attached-${level}`;
    s.userData.fixedScale = true;
    s.userData.copy = copy;
    s.userData.base = s.scale.clone();
    s.material.depthTest = true;
    s.material.depthWrite = false;
    if (level !== 'card') s.center.set(.5, 0);
    s.visible = false;
  }
  return sprites;
}
export type Labels = ReturnType<typeof makeLabels>;
export function disposeLabels(labels: Labels) {
  for (const s of Object.values(labels)) { s.removeFromParent(); disposeSprite(s); }
}
/** A fixed pixel budget; no movement, clamping, variable font shrinking, or distance-enlarged banners. */
export function sizeLabels(labels: Labels, camera: THREE.PerspectiveCamera, width: number, height: number) {
  for (const [level, s] of Object.entries(labels)) {
    s.scale.copy(s.userData.base);
    const box = spriteBox(s, camera, width, height);
    if (!box) continue;
    const h = level === 'icon' ? 24 : level === 'name' ? 32 : 18 / s.userData.textShare.min;
    s.scale.multiplyScalar(h / box.height);
  }
}
