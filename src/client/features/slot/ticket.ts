// The tickets the dispatcher machine prints as its last reel stops: a butter-yellow slip with the task's name,
// thrown out of the tray in an arc to the desk of the employee who took the task on, where it lies by the
// laptop for a while and then shrinks away. One whose employee isn't on this floor flies up and fades.
import * as THREE from 'three';
import type { TaskDispatch } from '../../../shared/protocol';
import type { Ctx } from '../../core/context';
import { store } from '../../state';
import { fit } from './logic';
import { LOOK, roundFont, text } from './look';
import { sceneWidth } from '../../world/scene-text';

/** How long the flight takes, how long it lies on the desk, and how long it takes to shrink away (ms). */
const FLY_MS = 1600;
const LIE_MS = 30_000;
const GONE_MS = 500;
/** The most tickets about at once; another prints over the oldest. */
const MAX = 8;
/** Bigger than a real one, so it reads from across the room. */
const SIZE = { w: 0.4, d: 0.2 };

interface Ticket {
  group: THREE.Group;
  from: THREE.Vector3;
  to: THREE.Vector3;
  yaw: number;
  /** Lands on a desk, or flies off and fades. */
  lands: boolean;
  start: number;
  texture: THREE.CanvasTexture;
}

function face(task: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = LOOK.butter;
  g.fillRect(0, 0, 256, 128);
  g.strokeStyle = LOOK.cocoa;
  g.lineWidth = 10;
  g.strokeRect(5, 5, 246, 118);
  g.setLineDash([8, 8]);
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(58, 14);
  g.lineTo(58, 114);
  g.stroke();
  g.setLineDash([]);
  g.textAlign = 'left';
  g.textBaseline = 'middle';
  g.font = roundFont(900, 30);
  text(g, fit((s) => sceneWidth(g, s), task, 176), 70, 64, LOOK.cocoa);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Tickets {
  private readonly list: Ticket[] = [];
  private readonly geometry = new THREE.BoxGeometry(SIZE.w, 0.006, SIZE.d);

  constructor(private readonly ctx: Ctx) {}

  get count(): number {
    return this.list.length;
  }

  /** Where on this floor `name`'s desk puts a ticket: on the laptop's right, back from its front edge, clear of it and of the owl's letter on its left (features/owl/world.ts). */
  private deskOf(name: string): { at: THREE.Vector3; yaw: number } | null {
    const w = [...store.workers.values()].find((x) => x.name === name);
    const desk = w?.deskId ? this.ctx.world().desks.get(w.deskId) : undefined;
    if (!desk?.laptopAnchor.parent) return null;
    const at = desk.laptopAnchor.getWorldPosition(new THREE.Vector3());
    const q = desk.group.getWorldQuaternion(new THREE.Quaternion());
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(q).setY(0).normalize();
    const toward = new THREE.Vector3(0, 0, 1).applyQuaternion(q).setY(0).normalize();
    return { at: at.addScaledVector(right, 0.55).addScaledVector(toward, -0.32).add(new THREE.Vector3(0, 0.006, 0)), yaw: Math.atan2(toward.x, toward.z) - 0.2 };
  }

  print(from: THREE.Vector3, d: TaskDispatch) {
    if (this.list.length >= MAX) this.remove(this.list[0]);
    const texture = face(d.task || d.target);
    const paper = new THREE.MeshBasicMaterial({ color: LOOK.butter });
    const top = new THREE.MeshBasicMaterial({ map: texture });
    // The face on its top (+y), plain paper elsewhere.
    const group = new THREE.Group();
    group.add(new THREE.Mesh(this.geometry, [paper, paper, top, paper, paper, paper]));
    const desk = this.deskOf(d.target);
    const to = desk?.at ?? from.clone().add(new THREE.Vector3(0, 3, 0.6));
    group.position.copy(from);
    this.ctx.scene.add(group);
    this.list.push({ group, from: from.clone(), to, yaw: desk?.yaw ?? 0, lands: !!desk, start: performance.now(), texture });
  }

  private remove(t: Ticket) {
    this.ctx.scene.remove(t.group);
    t.texture.dispose();
    t.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) (m.material as THREE.Material[]).forEach((x) => x.dispose());
    });
    this.list.splice(this.list.indexOf(t), 1);
  }

  update(now: number) {
    for (const t of [...this.list]) {
      const age = now - t.start;
      const g = t.group;
      if (age < FLY_MS) {
        // Up and over in an arc, tumbling, settling flat as it comes down.
        const k = age / FLY_MS;
        const e = k * k * (3 - 2 * k);
        g.position.lerpVectors(t.from, t.to, e);
        g.position.y += Math.sin(Math.PI * e) * (1.2 + t.from.distanceTo(t.to) * 0.12);
        g.rotation.set((1 - e) * 6 * Math.PI, t.yaw + (1 - e) * 2, (1 - e) * 0.6);
        g.scale.setScalar(t.lands ? 1 : 1 - Math.max(0, k - 0.6) / 0.4);
        if (!t.lands && k > 0.98) this.remove(t);
        continue;
      }
      if (!t.lands) {
        this.remove(t);
        continue;
      }
      g.position.copy(t.to);
      g.rotation.set(0, t.yaw, 0);
      const gone = age - FLY_MS - LIE_MS;
      if (gone > 0) {
        g.scale.setScalar(Math.max(0, 1 - gone / GONE_MS));
        if (gone >= GONE_MS) this.remove(t);
      }
    }
  }

  /** Every ticket goes: another floor's desks are other people's. */
  clear() {
    for (const t of [...this.list]) this.remove(t);
  }
}
