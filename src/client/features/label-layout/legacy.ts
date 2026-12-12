/**
 * Layers the labels over the workers' heads so they stay readable from far away and from above.
 * Far off, a worker shows only its short name; its task card opens when you are near, when the
 * pointer is on it, or when its staff card is open. Names slide aside (or drop out) rather than lie
 * on top of each other, a card never covers a name or a pin that matters more, and a worker that
 * asks for you keeps its red pin and goes first.
 */
import * as THREE from 'three';
import type { Ctx } from '../../core/context';
import type { Parts } from '../../core/parts';
import { arrange, contains, openCards, union, type Box, type Tag } from './layout';
import { screenPoint, spriteBox } from './project';
import { hudBoxes } from './hud';
import { NAME_TAG_PX, PILL_HEIGHT, TASK_CARD_PX } from '../../world/scene-type';

/** Room (px) kept free at the edge of the screen, and how far from a label the pointer still counts as on it. */
const EDGE = 8;
const REACH = 6;
const LINGER = 24;
/** A worker's body below its name, in metres, for aiming the pointer at it. */
const BODY = { depth: 0.95, width: 0.6 };
/** A worker's face over its feet, and how big it is (m), for keeping names off it. */
const FACE = { y: 0.85, size: 0.3 };

const isName = (o: THREE.Object3D): o is THREE.Sprite => (o as THREE.Sprite).isSprite === true && o.name === 'worker-name';
const isCard = (o: THREE.Object3D): o is THREE.Sprite => (o as THREE.Sprite).isSprite === true && o.name !== 'worker-name';

/** Hides or shows a sprite without undoing something else that hid it. */
function show(sprite: THREE.Sprite, on: boolean) {
  if (on) {
    if (sprite.userData.layoutHid) sprite.visible = true;
    sprite.userData.layoutHid = false;
  } else if (sprite.visible || sprite.userData.layoutHid) {
    sprite.visible = false;
    sprite.userData.layoutHid = true;
  }
}

/** A name tag's height on the screen (CSS px): its text stays inside NAME_TAG_PX, never a speck, never a banner over someone beside you. */
const TAG = { min: NAME_TAG_PX.min * PILL_HEIGHT, most: NAME_TAG_PX.most * PILL_HEIGHT };

/** Sizes a name tag from the size it was made at, so the camera's distance changes it less. */
function fit(tag: THREE.Sprite, camera: THREE.PerspectiveCamera, width: number, height: number) {
  const base = (tag.userData.labelBase ??= tag.scale.clone()) as THREE.Vector3;
  tag.scale.copy(base);
  const seen = spriteBox(tag, camera, width, height);
  if (seen) tag.scale.multiplyScalar(Math.min(TAG.most, Math.max(TAG.min, seen.height)) / seen.height);
}

/** Sizes a task card the same way, by its text: its smallest text no smaller than TASK_CARD_PX.min, its title no bigger than .most. */
function fitCard(card: THREE.Sprite, camera: THREE.PerspectiveCamera, width: number, height: number) {
  const share = card.userData.textShare as { min: number; max: number } | undefined;
  // A status bubble (zzz, a word over its head) has no text shares: it keeps a name tag's size on the screen.
  if (!share) return fit(card, camera, width, height);
  const base = (card.userData.labelBase ??= card.scale.clone()) as THREE.Vector3;
  card.scale.copy(base);
  const seen = spriteBox(card, camera, width, height);
  if (!seen) return;
  const grow = Math.max(1, TASK_CARD_PX.min / (seen.height * share.min));
  const shrink = Math.min(1, TASK_CARD_PX.most / (seen.height * share.max));
  card.scale.multiplyScalar(grow > 1 ? grow : shrink);
}

export function mountLegacyLabelLayout(ctx: Ctx, parts: Pick<Parts, 'views' | 'needsYou' | 'dog' | 'cat'>, selected: () => string | undefined) {
  const { camera, canvas, scene, player } = ctx;
  let open = new Set<string>();
  const reach = new Map<string, Box>();
  const drawnReach = new Map<string, Box>();
  const pointer = { x: -1, y: -1, over: false };
  let hovered: string | undefined;
  window.addEventListener('pointermove', (e) => {
    const r = canvas.getBoundingClientRect();
    pointer.x = e.clientX - r.left;
    pointer.y = e.clientY - r.top;
    pointer.over = e.target === canvas;
  });
  document.addEventListener('pointerleave', () => (pointer.over = false));

  const world = new THREE.Vector3();
  const inScene = (o: THREE.Object3D) => {
    for (let p: THREE.Object3D | null = o; p; p = p.parent) {
      if (!p.visible) return false;
      if (p === scene) return true;
    }
    return false;
  };

  ctx.ticks.add('hud', () => {
    const W = canvas.clientWidth;
    const H = canvas.clientHeight;
    if (!W || !H) return;
    const viewport: Box = { left: EDGE, top: EDGE, width: W - 2 * EDGE, height: H - 2 * EDGE };
    camera.updateMatrixWorld();
    // Where the pointer aims: on the screen, or the middle of it while the mouse is captured.
    const aim = document.pointerLockElement ? { x: W / 2, y: H / 2 } : pointer.over ? pointer : undefined;
    const chosen = selected();

    const tags: Tag[] = [];
    const sprites = new Map<string, { names: THREE.Sprite[]; cards: THREE.Sprite[] }>();
    const anchors = new Map<string, { x: number; y: number; w: number; h: number }>();
    for (const [id, v] of parts.views.workerViews) {
      const root = v.model.root;
      if (!inScene(root)) continue;
      const names = root.children.filter(isName);
      const cards = root.children.filter(isCard);
      // Measured where they'd be with nothing moved.
      for (const n of names) {
        n.center.set(0.5, 0.5);
        show(n, true);
        fit(n, camera, W, H);
      }
      for (const c of cards) {
        c.center.copy((c.userData.layoutCenter ??= c.center.clone()) as THREE.Vector2);
        show(c, true);
        fitCard(c, camera, W, H);
      }
      const nb = names.map((n) => spriteBox(n, camera, W, H)).find(Boolean);
      const cardBoxes = cards.map((c) => spriteBox(c, camera, W, H)).filter((b): b is NonNullable<typeof b> => !!b);
      const cb = cardBoxes.reduce<Box | undefined>((all, b) => (all ? union(all, b) : b), undefined);
      const anchor = nb ?? cb;
      if (!anchor || anchor.left > W || anchor.top > H || anchor.left + anchor.width < 0 || anchor.top + anchor.height < 0) continue;
      const name = nb && { left: Math.max(EDGE, Math.min(W - EDGE - nb.width, nb.left)), top: Math.max(EDGE, Math.min(H - EDGE - nb.height, nb.top)), width: nb.width, height: nb.height };
      // Where you'd point to pick it: its label and the body under it.
      let rect: Box = cb && name ? union(cb, name) : (cb ?? name)!;
      if (nb) {
        names[0].getWorldPosition(world);
        const below = screenPoint(world.setY(world.y - BODY.depth), camera, W, H);
        if (below) rect = union(rect, { left: below.x - BODY.width * below.perMetre / 2, top: nb.y, width: BODY.width * below.perMetre, height: below.y - nb.y });
      }
      reach.set(id, rect);
      anchors.set(id, { x: nb?.x ?? 0, y: nb?.y ?? 0, w: nb?.width ?? 0, h: nb?.height ?? 0 });
      sprites.set(id, { names, cards });
      tags.push({ id, depth: (nb ?? cardBoxes[0]).depth, away: Math.hypot(root.getWorldPosition(world).x - player.pos.x, world.z - player.pos.z), pinned: undefined, asking: v.status === 'needs_input', name, card: cb });
    }
    for (const id of reach.keys()) if (!sprites.has(id)) { reach.delete(id); drawnReach.delete(id); }
    // The pets' name tags come out the size of the workers' names (they aren't laid out with them: a pet
    // wanders). Their bubbles are left as they are.
    for (const pet of [parts.dog, parts.cat]) {
      if (!inScene(pet.root)) continue;
      for (const s of pet.root.children) if ((s as THREE.Sprite).isSprite && s.name === 'pet-name') fit(s as THREE.Sprite, camera, W, H);
    }

    // Hover: keep the one the pointer is still near; else the closest label to it.
    if (!aim) hovered = undefined;
    else {
      const still = hovered && (drawnReach.get(hovered) ?? reach.get(hovered));
      if (!(still && contains(still, aim.x, aim.y, LINGER))) {
        hovered = undefined;
        let best = Infinity;
        for (const [id, original] of reach) {
          const r = drawnReach.get(id) ?? original;
          if (!contains(r, aim.x, aim.y, REACH) && !contains(original, aim.x, aim.y, REACH)) continue;
          const d = Math.hypot(r.left + r.width / 2 - aim.x, r.top + r.height / 2 - aim.y);
          if (d < best) [best, hovered] = [d, id];
        }
      }
    }
    for (const t of tags) t.pinned = t.id === chosen ? 'selected' : t.id === hovered ? 'hovered' : undefined;

    // The red pins stay where they are; everything else makes room for them.
    const pins: Box[] = hudBoxes(canvas);
    for (const [id, beacon] of parts.needsYou.beacons) {
      if (!beacon.root.visible || !sprites.has(id)) continue;
      const pin = beacon.root.children.find((c): c is THREE.Sprite => (c as THREE.Sprite).isSprite === true);
      const box = pin && spriteBox(pin, camera, W, H);
      if (box) pins.push(box);
    }

    // The workers' faces too: a name drawn over everything slides off someone's face rather than cover it.
    for (const [, v] of parts.views.workerViews) {
      if (!inScene(v.model.root)) continue;
      v.model.root.getWorldPosition(world);
      const face = screenPoint(world.setY(world.y + FACE.y), camera, W, H);
      if (!face || face.x < 0 || face.y < 0 || face.x > W || face.y > H) continue;
      const r = (FACE.size * face.perMetre) / 2;
      pins.push({ left: face.x - r, top: face.y - r, width: r * 2, height: r * 2 });
    }

    open = openCards(tags, open);
    const placed = arrange(tags, open, pins, viewport);
    for (const [id, p] of placed) {
      const { names, cards } = sprites.get(id)!;
      for (const c of cards) {
        const box = spriteBox(c, camera, W, H);
        const original = tags.find(t => t.id === id)?.card;
        if (p.cardBox && original && box) {
          c.center.x -= (p.cardBox.left - original.left) / box.width;
          c.center.y += (p.cardBox.top - original.top) / box.height;
        }
        show(c, p.card);
      }
      for (const n of names) {
        show(n, !p.card && !!p.name);
        const a = anchors.get(id)!;
        if (p.name && a.w) n.center.set((a.x - p.name.left) / a.w, 1 - (a.y - p.name.top) / a.h);
      }
      const seen = [...names, ...cards].filter(s => s.visible).map(s => spriteBox(s, camera, W, H)).filter((b): b is NonNullable<typeof b> => !!b);
      if (seen.length) drawnReach.set(id, seen.slice(1).reduce<Box>(union, seen[0]));
      else drawnReach.delete(id);
    }
  });
}
