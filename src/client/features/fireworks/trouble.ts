// An agent whose last test run failed: black smoke curls off its laptop and a red cross hangs over its head,
// until its tests pass again. The smoke is a pool of dark soft sprites shared by every troubled laptop.

import * as THREE from 'three';
import { smokeAlpha, smokeSize } from './logic';

const MAX_PUFFS = 150;
/** Puffs a second off one laptop. */
const RATE = 8;

let blob: THREE.CanvasTexture | undefined;
let cross: THREE.CanvasTexture | undefined;

function blobTexture(): THREE.CanvasTexture {
  if (blob) return blob;
  // A cartoon puff: a few overlapping discs with a soft edge, white so the sprite can tint it.
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.shadowColor = '#fff';
  g.shadowBlur = 9;
  for (const [x, y, r] of [[64, 66, 36], [38, 74, 24], [90, 74, 26], [58, 40, 24], [84, 46, 20]]) {
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  blob = new THREE.CanvasTexture(c);
  blob.colorSpace = THREE.SRGBColorSpace;
  return blob;
}

/** The red cross: a thick white-edged ✕ in a red disc, inked round like everything else in the office. */
function crossTexture(): THREE.CanvasTexture {
  if (cross) return cross;
  const c = document.createElement('canvas');
  c.width = c.height = 192;
  const g = c.getContext('2d')!;
  g.lineCap = 'round';
  g.beginPath();
  g.arc(96, 96, 80, 0, Math.PI * 2);
  g.fillStyle = '#ef2d4f';
  g.fill();
  g.lineWidth = 14;
  g.strokeStyle = '#2b2d42';
  g.stroke();
  g.strokeStyle = '#ffffff';
  g.lineWidth = 26;
  g.beginPath();
  g.moveTo(62, 62);
  g.lineTo(130, 130);
  g.moveTo(130, 62);
  g.lineTo(62, 130);
  g.stroke();
  cross = new THREE.CanvasTexture(c);
  cross.colorSpace = THREE.SRGBColorSpace;
  cross.anisotropy = 4;
  return cross;
}

interface Puff {
  sprite: THREE.Sprite;
  vel: THREE.Vector3;
  age: number;
  life: number;
  size0: number;
  size1: number;
  peak: number;
}

/** The smoke of every troubled laptop. */
export class BlackSmoke {
  readonly group = new THREE.Group();
  private live: Puff[] = [];
  private free: Puff[] = [];
  private owed = new Map<string, number>();

  /** `dt` seconds on: `from` puffs out of each laptop in `sources` (keyed by who it is), and everything already in the air drifts. `scale` makes it bigger when the camera is far. */
  update(dt: number, sources: Map<string, THREE.Vector3>, scale: number) {
    for (const [id, at] of sources) {
      let owed = (this.owed.get(id) ?? Math.random()) + dt * RATE;
      while (owed >= 1) {
        owed -= 1;
        this.emit(at, scale);
      }
      this.owed.set(id, owed);
    }
    for (const id of this.owed.keys()) if (!sources.has(id)) this.owed.delete(id);
    for (let i = this.live.length - 1; i >= 0; i--) {
      const p = this.live[i];
      p.age += dt;
      if (p.age >= p.life) {
        this.group.remove(p.sprite);
        this.live.splice(i, 1);
        this.free.push(p);
        continue;
      }
      p.vel.x += Math.sin(p.age * 2.3 + p.life * 5) * dt * 0.5;
      p.sprite.position.addScaledVector(p.vel, dt);
      p.sprite.scale.setScalar(smokeSize(p.age, p.life, p.size0, p.size1));
      p.sprite.material.opacity = smokeAlpha(p.age, p.life, p.peak);
    }
  }

  private emit(at: THREE.Vector3, scale: number) {
    let p = this.free.pop();
    if (!p) {
      if (this.live.length >= MAX_PUFFS) {
        p = this.live.shift()!;
        this.group.remove(p.sprite);
      } else {
        const mat = new THREE.SpriteMaterial({ map: blobTexture(), color: '#16161c', transparent: true, depthWrite: false, opacity: 0 });
        mat.userData.outlineParameters = { visible: false };
        const sprite = new THREE.Sprite(mat);
        sprite.renderOrder = 9;
        // The overview makes every sprite bigger to read from up there; the smoke sizes itself (see scale).
        sprite.userData.fixedScale = true;
        p = { sprite, vel: new THREE.Vector3(), age: 0, life: 1, size0: 0, size1: 0, peak: 0 };
      }
    }
    p.sprite.position.set(at.x + (Math.random() - 0.5) * 0.12, at.y, at.z + (Math.random() - 0.5) * 0.12);
    p.vel.set((Math.random() - 0.5) * 0.2, 0.95 + Math.random() * 0.4, (Math.random() - 0.5) * 0.2);
    p.age = 0;
    p.life = 1.9 + Math.random() * 0.8;
    p.size0 = 0.12 * scale;
    p.size1 = (0.42 + Math.random() * 0.24) * scale;
    p.peak = 0.92;
    (p.sprite.material as THREE.SpriteMaterial).color.set(Math.random() < 0.3 ? '#2a2a33' : '#14141a');
    p.sprite.material.opacity = 0;
    (p.sprite.material as THREE.SpriteMaterial).rotation = Math.random() * Math.PI * 2;
    p.sprite.scale.setScalar(p.size0);
    this.group.add(p.sprite);
    this.live.push(p);
  }

  dispose() {
    for (const p of [...this.live, ...this.free]) p.sprite.material.dispose();
    this.group.removeFromParent();
  }
}

/** The red cross over a troubled agent's head, throbbing. */
export class RedCross {
  readonly sprite: THREE.Sprite;
  constructor() {
    const mat = new THREE.SpriteMaterial({ map: crossTexture(), transparent: true, depthWrite: false, depthTest: false });
    mat.userData.outlineParameters = { visible: false };
    this.sprite = new THREE.Sprite(mat);
    this.sprite.renderOrder = 13;
    this.sprite.userData.fixedScale = true;
  }

  /** Over `head` (the top of what is over the worker), `size` meters across, at time `t`. */
  place(head: THREE.Vector3, size: number, t: number) {
    const throb = 1 + Math.sin(t * 6.5) * 0.09;
    this.sprite.position.set(head.x, head.y + size * 0.95 + Math.abs(Math.sin(t * 3.2)) * size * 0.12, head.z);
    this.sprite.scale.setScalar(size * throb);
    this.sprite.material.rotation = Math.sin(t * 5) * 0.06;
  }

  dispose() {
    this.sprite.removeFromParent();
    this.sprite.material.dispose();
  }
}
