/**
 * The office's own party and its own frowns, in two kinds:
 *
 * - A pull request merges: a plane tows「合并：任务名」across the top of the screen, and a small firework goes
 *   up over the head of the agent who did it (not over everyone: a day can have a dozen merges).
 * - An agent's tests fail: black smoke off its laptop and a red cross over its head, until its next run passes.
 *
 * Both come from the herdr source (server/herdr/ceremony.ts, messages in shared/protocol/celebrations.ts).
 */
import * as THREE from 'three';
import type { Ctx } from '../../core/context';
import type { Parts } from '../../core/parts';
import { store } from '../../state';
import { Banner } from './banner';
import { Firework } from './burst';
import { MergeQueue } from './logic';
import { BlackSmoke, RedCross } from './trouble';

type Views = Pick<Parts, 'views'>;
interface Merge {
  number?: number;
  title: string;
  workerId?: string;
}

/** The top of what is over a worker's head (its card, its name), in meters over its feet. */
function topOf(root: THREE.Object3D): number {
  let top = 1.7;
  for (const c of root.children) {
    const s = c as THREE.Sprite;
    if (s.isSprite && s.visible) top = Math.max(top, s.position.y + s.scale.y * (1 - s.center.y));
  }
  return top;
}

export function installFireworks(ctx: Ctx, parts: Views) {
  const { scene, camera } = ctx;
  const banner = new Banner();
  const queue = new MergeQueue<Merge>();
  const fireworks = new Set<Firework>();
  const smoke = new BlackSmoke();
  scene.add(smoke.group);
  /** Agents whose last test run failed, by worker id. */
  const failing = new Set<string>();
  const crosses = new Map<string, RedCross>();
  let flying = false;

  const head = new THREE.Vector3();
  const feet = new THREE.Vector3();
  const size = new THREE.Vector3();
  /** Where the top of what is over the worker's head is in the world, or null if it isn't drawn on this floor. */
  function headOf(id: string, into: THREE.Vector3): THREE.Vector3 | null {
    const root = parts.views.workerViews.get(id)?.model.root;
    if (!root?.parent) return null;
    root.getWorldPosition(feet);
    into.set(feet.x, feet.y + topOf(root) * root.getWorldScale(size).y, feet.z);
    return into;
  }

  /** The firework colours itself after the worker. */
  function launch(id: string) {
    const v = parts.views.workerViews.get(id);
    const at = headOf(id, new THREE.Vector3());
    if (!v || !at) return;
    const far = Math.min(2.2, Math.max(1, camera.position.distanceTo(at) / 12));
    const fw = new Firework(at.setY(at.y + 0.35), store.workers.get(id)?.color ?? '#ffd166', far);
    scene.add(fw.points);
    fireworks.add(fw);
    ctx.confetti.burst(at.x, at.y + 2.4, at.z, 30);
  }

  function next() {
    if (flying) return;
    const m = queue.next();
    if (!m) return;
    flying = true;
    banner.fly(m.number, m.title, () => {
      flying = false;
      next();
    });
    if (m.workerId) launch(m.workerId);
  }

  ctx.messages.on('merge.celebrate', (msg) => {
    queue.push({ number: msg.number, title: msg.title, workerId: msg.workerId });
    next();
  });
  ctx.messages.on('tests.state', (msg) => {
    if (msg.state === 'failed') failing.add(msg.workerId);
    else failing.delete(msg.workerId);
  });

  const laptop = new THREE.Vector3();
  ctx.ticks.add('others', ({ dt, t }) => {
    // How many pixels a meter one meter away is on screen (three.js's own point sizes forget the field of view).
    const pxPerMeter = ctx.renderer.domElement.height / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    for (const fw of fireworks) {
      fw.update(dt, pxPerMeter);
      if (fw.done) {
        fw.dispose();
        fireworks.delete(fw);
      }
    }
    // Who is in trouble and in view: smoke off the laptop, a cross over the head.
    const sources = new Map<string, THREE.Vector3>();
    let far = 1;
    for (const id of failing) {
      const v = parts.views.workerViews.get(id);
      const desk = v && ctx.world().desks.get(v.deskId);
      const at = headOf(id, head);
      let cross = crosses.get(id);
      if (!v || !desk || !at || !desk.laptopAnchor.parent) {
        if (cross) cross.sprite.visible = false;
        continue;
      }
      const dist = camera.position.distanceTo(at);
      far = Math.max(far, dist / 9);
      const grow = Math.min(2.2, Math.max(1, dist / 10));
      if (!cross) {
        cross = new RedCross();
        crosses.set(id, cross);
        scene.add(cross.sprite);
      }
      cross.sprite.visible = true;
      cross.place(at, 0.5 * grow, t);
      sources.set(id, desk.laptopAnchor.getWorldPosition(laptop.clone()).add(new THREE.Vector3(0, 0.18, 0)));
    }
    for (const [id, cross] of crosses) {
      if (failing.has(id)) continue;
      cross.dispose();
      crosses.delete(id);
    }
    smoke.update(dt, sources, far);
  });

  // For trying them from the console or a headless browser: __fireworks.merge('任务名', workerId, 12), __fireworks.tests(workerId, 'failed').
  (window as unknown as Record<string, unknown>).__fireworks = {
    merge: (title: string, workerId?: string, number = 1) => {
      queue.push({ number, title, workerId });
      next();
    },
    tests: (workerId: string, state: 'failed' | 'passed') => (state === 'failed' ? failing.add(workerId) : failing.delete(workerId)),
  };
}
