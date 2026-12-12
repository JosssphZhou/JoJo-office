import type { Ctx } from '../../core/context';
import type { Parts } from '../../core/parts';
import type { Sprite } from 'three';
import { hudBoxes } from '../label-layout/hud';
import { spriteBox } from '../label-layout/project';
import { placeAmbient } from './layout';

/** Readability for pets and scene characters; employee anchors belong to label-layout. */
export function installAmbientLabels(ctx: Ctx, parts: Pick<Parts, 'views' | 'needsYou'>) {
  /** Hidden for want of room in this frame only; still shown as far as their owners know. */
  let hid: Sprite[] = [];
  ctx.ticks.add('hud', () => {
    const { canvas, scene, camera } = ctx;
    const W = canvas.clientWidth, H = canvas.clientHeight;
    if (!W || !H) return;
    camera.updateMatrixWorld();
    const occupied = hudBoxes(canvas);
    const shown = (s: Sprite) => {
      for (let p = s.parent; p; p = p.parent) if (!p.visible) return false;
      return s.visible;
    };
    const staff = new Set([...parts.views.workerViews.values()].map(v => v.model.root));
    for (const root of [...staff, ...[...parts.needsYou.beacons.values()].map(b => b.root)]) {
      for (const child of root.children) {
        const s = child as Sprite;
        if (!s.isSprite || !shown(s)) continue;
        const box = spriteBox(s, camera, W, H);
        if (box) occupied.push(box);
      }
    }
    hid = placeAmbient(scene, camera, W, H, occupied, { left: 8, top: 8, width: W - 16, height: H - 16 }, staff);
  });
  // Back once the frame is drawn (core/loop.ts draws first): an owner that puts its label away meanwhile, like the
  // stair guard's 「老板请进」 timing out off screen, has it stay away instead of shown again here for good.
  ctx.ticks.add('render', () => {
    for (const s of hid) s.visible = true;
    hid = [];
  });
}
