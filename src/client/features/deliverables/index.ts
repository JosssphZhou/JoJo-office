/**
 * Where a task stands, over the employee who has it: a marker beside his name tag once his task is
 * handed back, merged or blocked, so the boss sees it from across the office. ui.ts has the model and
 * task rows and the task file window, which the staff card no longer shows (it is the terminal only).
 */
import * as THREE from 'three';
import type { Ctx } from '../../core/context';
import type { Parts } from '../../core/parts';
import { store } from '../../state';
import { disposeSprite, textSprite } from '../../world/toon';
import { markerOf } from './logic';

/** The gap between a name tag and its marker, in tag heights. */
const GAP = 0.15;

interface Marker {
  sprite: THREE.Sprite;
  /** What it says: it's drawn again only when this changes. */
  text: string;
  /** Its size as drawn, as a share of the name tag's size as drawn (both are the same height). */
  ratio: number;
}

export function installDeliverables(ctx: Ctx, parts: Pick<Parts, 'views'>) {
  const { camera } = ctx;
  const markers = new Map<string, Marker>();
  const right = new THREE.Vector3();
  const facing = new THREE.Quaternion();

  function drop(id: string) {
    const m = markers.get(id);
    if (!m) return;
    m.sprite.removeFromParent();
    disposeSprite(m.sprite);
    markers.delete(id);
  }

  // The marker hangs on the name tag, so it goes wherever the tag goes: label-layout moves, sizes and
  // hides the tag, and the marker follows it (a marker hung on the worker would be taken for a task card).
  ctx.ticks.add('hud', () => {
    const views = parts.views.workerViews;
    for (const id of markers.keys()) if (!views.has(id) || !store.workers.has(id)) drop(id);
    for (const w of store.workers.values()) {
      const view = views.get(w.id);
      const want = view && w.createdBy === 'herdr' ? markerOf(w.staff?.stage) : undefined;
      const root = view?.model.root;
      const tag = root?.children.find((c) => c.name === 'worker-name') as THREE.Sprite | undefined;
      let m = markers.get(w.id);
      if (!want || !root || !tag) {
        drop(w.id);
        continue;
      }
      // A new tag (the name changed) or a new text: drawn again.
      if (m && (m.text !== want.text || m.sprite.parent !== tag)) {
        drop(w.id);
        m = undefined;
      }
      if (!m) {
        const sprite = textSprite(want.text, { bg: want.bg, color: want.color, size: 36, border: '#2b2d42' });
        sprite.userData.fixedScale = true;
        sprite.renderOrder = 12;
        const base = (tag.userData.labelBase as THREE.Vector3 | undefined) ?? tag.scale;
        m = { sprite, text: want.text, ratio: sprite.scale.x / base.x };
        // The same height as the tag (it is drawn the same size), and as wide as its words.
        sprite.scale.set(m.ratio, 1, 1);
        tag.add(sprite);
        markers.set(w.id, m);
      }
      // To the right of the tag as the camera sees it: the worker's own left and right turn with the way he faces.
      // The offset is worked out in the root's space, then in the tag's, which is the root's scaled and moved.
      const d = (tag.scale.x + m.ratio * tag.scale.x) / 2 + GAP * tag.scale.y;
      right.set(1, 0, 0).applyQuaternion(camera.quaternion).applyQuaternion(root.getWorldQuaternion(facing).invert());
      m.sprite.position.set((right.x * d) / tag.scale.x, (right.y * d) / tag.scale.y, (right.z * d) / tag.scale.z);
    }
  });
}
