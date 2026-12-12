import * as THREE from 'three';
import { SCENE, sceneFont } from '../../world/scene-text';

// What floats up off the boss while they're away (see show.ts): smoke rings off the railing, and the
// Zzz over them asleep.

const RING_LIFE = 5;

/** Smoke rings: blown out along the way they face, slowing, widening, drifting up and thinning away. */
export class SmokeRings {
  readonly group = new THREE.Group();
  private geo = new THREE.TorusGeometry(0.07, 0.016, 8, 24);
  private rings: { mesh: THREE.Mesh<THREE.TorusGeometry, THREE.MeshBasicMaterial>; vel: THREE.Vector3; age: number; spin: number }[] = [];

  constructor() {
    this.group.renderOrder = 5;
  }

  /** A ring out of the mouth at `at`, going `dir`. */
  blow(at: THREE.Vector3, dir: THREE.Vector3) {
    const mat = new THREE.MeshBasicMaterial({ color: '#f1f3f5', transparent: true, opacity: 0, depthWrite: false });
    const mesh = new THREE.Mesh(this.geo, mat);
    mesh.position.copy(at);
    // Its hole faces the way it's blown.
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir.clone().normalize());
    this.group.add(mesh);
    this.rings.push({ mesh, vel: dir.clone().normalize().multiplyScalar(0.32), age: 0, spin: (Math.random() - 0.5) * 0.6 });
  }

  update(dt: number) {
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.age += dt;
      const u = r.age / RING_LIFE;
      if (u >= 1) {
        this.group.remove(r.mesh);
        r.mesh.material.dispose();
        this.rings.splice(i, 1);
        continue;
      }
      // Out it goes, slowing, and up as it warms.
      r.vel.multiplyScalar(Math.exp(-dt * 0.9));
      r.mesh.position.addScaledVector(r.vel, dt);
      r.mesh.position.y += dt * 0.16;
      r.mesh.rotateX(r.spin * dt);
      r.mesh.scale.setScalar(1 + u * 2.6);
      r.mesh.material.opacity = Math.min(1, r.age / 0.3) * 0.85 * (1 - u) ** 1.4;
    }
  }

  get count(): number {
    return this.rings.length;
  }
}

/** A Z drawn the way the scene's letters are: chunky, white, with the cocoa outline. */
function zTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.font = sceneFont(900, 104);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.lineWidth = 16;
  g.strokeStyle = SCENE.ink;
  g.strokeText('Z', 64, 70);
  g.fillStyle = '#ffffff';
  g.fillText('Z', 64, 70);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** How often a Z comes up (s), and how long each takes to float off. */
const Z_EVERY = 0.85;
const Z_LIFE = 2.6;

/** Zzz over someone asleep: one Z after another coming up off their head, swaying out, growing and fading. */
export class Zzz {
  readonly group = new THREE.Group();
  private tex: THREE.CanvasTexture | null = null;
  private zs: { sprite: THREE.Sprite; age: number; side: number }[] = [];
  private next = 0;
  private n = 0;

  update(dt: number) {
    this.next -= dt;
    if (this.next <= 0) {
      this.next = Z_EVERY;
      this.tex ??= zTexture();
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex, transparent: true, depthWrite: false, opacity: 0 }));
      sprite.renderOrder = 10;
      this.group.add(sprite);
      this.zs.push({ sprite, age: 0, side: this.n++ % 2 ? 1 : -1 });
    }
    for (let i = this.zs.length - 1; i >= 0; i--) {
      const z = this.zs[i];
      z.age += dt;
      const u = z.age / Z_LIFE;
      if (u >= 1) {
        this.group.remove(z.sprite);
        z.sprite.material.dispose();
        this.zs.splice(i, 1);
        continue;
      }
      z.sprite.position.set(0.12 + u * 0.35 + Math.sin(u * 5) * 0.06 * z.side, u * 0.75, 0);
      z.sprite.scale.setScalar(0.16 + u * 0.22);
      z.sprite.material.rotation = -0.25 + Math.sin(u * 4) * 0.12;
      z.sprite.material.opacity = Math.min(1, z.age / 0.25) * (1 - u) ** 1.2;
    }
  }

  /** Gone at once, ready to start again. */
  clear() {
    for (const z of this.zs) {
      this.group.remove(z.sprite);
      z.sprite.material.dispose();
    }
    this.zs = [];
    this.next = 0;
  }

  get count(): number {
    return this.zs.length;
  }
}
