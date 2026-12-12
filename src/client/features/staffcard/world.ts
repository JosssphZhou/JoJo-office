// The staff card's things in the 3D office: picking an employee with the mouse, and the line the boss
// just said that shows over his head for a few seconds.
import * as THREE from 'three';
import { disposeSprite, textSprite } from '../../world/toon';

/** What the mouse can pick of an employee: his model's root. */
export type Pickable = { model: { root: THREE.Object3D } };

/** How far (px) from an employee's chest a click still counts as on him, when it misses everything drawn. */
const NEAR_PX = 44;

function shown(o: THREE.Object3D): boolean {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) return false;
  return true;
}

/**
 * Who the click at `ndc` is on: the employee whose model (name tag and card too) the ray hits first,
 * else the one standing closest to it on the screen. Only ids in `ids` can be picked.
 */
export function pickWorker(camera: THREE.Camera, views: ReadonlyMap<string, Pickable>, ids: ReadonlySet<string>, ndc: THREE.Vector2, size: { width: number; height: number }): string | undefined {
  const ray = new THREE.Raycaster();
  ray.setFromCamera(ndc, camera);
  const roots = new Map<THREE.Object3D, string>();
  for (const [id, v] of views) if (ids.has(id) && shown(v.model.root)) roots.set(v.model.root, id);
  for (const hit of ray.intersectObjects([...roots.keys()], true)) {
    if (!hit.object.visible) continue;
    for (let o: THREE.Object3D | null = hit.object; o; o = o.parent) {
      const id = roots.get(o);
      if (id) return id;
    }
  }
  let best: string | undefined;
  let bestD = NEAR_PX;
  const p = new THREE.Vector3();
  for (const [root, id] of roots) {
    root.getWorldPosition(p);
    p.y += 0.7;
    p.project(camera);
    if (p.z > 1) continue;
    const d = Math.hypot(((p.x - ndc.x) * size.width) / 2, ((p.y - ndc.y) * size.height) / 2);
    if (d < bestD) {
      bestD = d;
      best = id;
    }
  }
  return best;
}

/** How high over a worker's feet the top of what's over his head is: his card or bubble, or his name (as needsyou does). */
function topOf(root: THREE.Object3D, skip: THREE.Object3D): number {
  let top = 1.7;
  for (const c of root.children) {
    const s = c as THREE.Sprite;
    if (s.isSprite && s.visible && s !== skip) top = Math.max(top, s.position.y + s.scale.y * (1 - s.center.y));
  }
  return top;
}

/** How much bigger the overview draws labels than the office does (as features/overview does). */
const OVERVIEW_LABEL_SCALE = 1.9;

/** How long what was said stays over his head. */
export const SAID_MS = 6000;

interface Said {
  sprite: THREE.Sprite;
  until: number;
}

/** The lines just said to employees, each over its employee's head until it's been up for SAID_MS. */
export class SaidBubbles {
  private readonly said = new Map<string, Said>();

  /** Shows `text` over `root` (the one up there already is replaced). */
  add(id: string, root: THREE.Object3D, text: string, now: number) {
    this.drop(id);
    const clipped = [...text].length > 30 ? `${[...text].slice(0, 30).join('')}…` : text;
    const sprite = textSprite(clipped, { bg: '#fffaf3', color: '#2b2d42', size: 46, border: '#06d6a0', icon: 'message-square', emoji: 'keep' });
    // Over the other cards in a crowded row: what was just said is the thing to see.
    sprite.material.depthTest = false;
    sprite.renderOrder = 30;
    // Seen from the overview's height it is drawn bigger, as the overview does for every label (it leaves a sprite marked fixedScale to us).
    sprite.userData.fixedScale = true;
    if (document.documentElement.classList.contains('overview')) sprite.scale.multiplyScalar(OVERVIEW_LABEL_SCALE);
    root.add(sprite);
    this.said.set(id, { sprite, until: now + SAID_MS });
  }

  /** Keeps each above everything else over its head, and takes down the ones that have had their time (or whose employee left). */
  tick(now: number, rootOf: (id: string) => THREE.Object3D | undefined) {
    for (const [id, s] of this.said) {
      const root = rootOf(id);
      if (!root || s.sprite.parent !== root || now >= s.until) {
        this.drop(id);
        continue;
      }
      s.sprite.position.y = topOf(root, s.sprite) + 0.12 + (s.sprite.scale.y * s.sprite.center.y) + 0.3;
    }
  }

  has(id: string): boolean {
    return this.said.has(id);
  }

  private drop(id: string) {
    const s = this.said.get(id);
    if (!s) return;
    s.sprite.removeFromParent();
    disposeSprite(s.sprite);
    this.said.delete(id);
  }
}
