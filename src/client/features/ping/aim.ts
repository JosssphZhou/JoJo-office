/**
 * Where a ping lands: the first thing the ray through the middle of the wheel hits (the floor, a desk,
 * a worker, a pet, a board), and which of those it is, so the ping stays on it. What's in the way is
 * what you can aim at to use (as input/pointer.ts does): the floor you're on and its furniture, the
 * pets and the ball; with nothing hit, the floor under you, far out along the ray.
 */
import * as THREE from 'three';
import type { PingTarget } from '../../../shared/ping';
import type { Ctx } from '../../core/context';
import type { Parts } from '../../core/parts';

export type AimParts = Pick<Parts, 'rooftop' | 'dog' | 'cat' | 'views'>;

/** How far (m) a ping can be put. */
const REACH = 80;

export function pingAimer(ctx: Ctx, parts: AimParts) {
  const raycaster = new THREE.Raycaster();
  raycaster.far = REACH;
  const floor = new THREE.Plane();
  const hitAt = new THREE.Vector3();

  function pickables(): THREE.Object3D[] {
    const roof = parts.rooftop.roof();
    if (ctx.upTop() && roof) return roof.pickables;
    return ctx.inOffice() ? [ctx.office.group, ...ctx.usables.pickables()] : ctx.world().pickables;
  }

  /** What `o` (something the ray hit) is a part of, if it's something a ping can stay on. */
  function targetOf(o: THREE.Object3D): PingTarget {
    const workers = new Map<THREE.Object3D, string>();
    for (const [id, v] of parts.views.workerViews) workers.set(v.model.root, id);
    const boards = new Map<THREE.Object3D, string>(Object.entries(ctx.world().boardMeshes).map(([k, m]) => [m, k]));
    for (let p: THREE.Object3D | null = o; p; p = p.parent) {
      const worker = workers.get(p);
      if (worker) return { type: 'worker', id: worker };
      if (p === parts.dog.root) return { type: 'pet', id: 'dog' };
      if (p === parts.cat.root) return { type: 'pet', id: 'cat' };
      const board = boards.get(p);
      if (board) return { type: 'board', id: board };
    }
    return { type: 'ground' };
  }

  /** Where the ray through `ndc` (normalized device coordinates) lands, and on what. */
  return function aim(ndc: THREE.Vector2): { at: [number, number, number]; target: PingTarget } {
    raycaster.setFromCamera(ndc, ctx.camera);
    for (const hit of raycaster.intersectObjects(pickables(), true)) {
      let shown = true;
      for (let o: THREE.Object3D | null = hit.object; o; o = o.parent) if (!o.visible) shown = false;
      if (!shown || (hit.object as THREE.Sprite).isSprite) continue;
      const p = hit.point;
      return { at: [p.x, p.y, p.z], target: targetOf(hit.object) };
    }
    // Nothing there (out of a window, at the sky): the floor you stand on, as far as the ray goes.
    floor.set(new THREE.Vector3(0, 1, 0), -ctx.player.pos.y);
    const ray = raycaster.ray;
    const p = ray.intersectPlane(floor, hitAt) && hitAt.distanceTo(ray.origin) <= REACH ? hitAt : ray.at(Math.min(REACH, 20), hitAt);
    return { at: [p.x, p.y, p.z], target: { type: 'ground' } };
  };
}

/** Where a ping shows now: on what it landed on (which may have moved), else where it landed. */
export function pingAnchor(ctx: Ctx, parts: AimParts, target: PingTarget, at: readonly [number, number, number]): (out: THREE.Vector3) => THREE.Vector3 {
  const fixed = new THREE.Vector3(...at);
  const on = (root: THREE.Object3D | undefined) => {
    if (!root) return (out: THREE.Vector3) => out.copy(fixed);
    // It keeps to where it was put on it: a worker's head stays its head as it walks off.
    const offset = fixed.clone().sub(root.getWorldPosition(new THREE.Vector3()));
    return (out: THREE.Vector3) => (root.parent ? root.getWorldPosition(out).add(offset) : out.copy(fixed));
  };
  if (target.type === 'worker') return on(parts.views.workerViews.get(target.id)?.model.root);
  if (target.type === 'pet') return on(target.id === 'dog' ? parts.dog.root : target.id === 'cat' ? parts.cat.root : undefined);
  return on(undefined);
}
