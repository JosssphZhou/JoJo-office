// Coins out of the dispatcher machine's tray: a small handful when a task is handed back, a fountain when one
// is merged. Each is a gold disc thrown out in front of the cabinet, falling, bouncing a couple of times on the floor,
// lying there a few seconds and shrinking away. They share one geometry and one material, so a jackpot's
// hundred coins cost a hundred draws and no memory to speak of.

import * as THREE from 'three';
import { toon } from '../../world/toon';

const GRAVITY = 9.8;
const LIFE = 5;
const SHRINK = 0.6;
/** The most coins alive at once; a jackpot on top of another drops the oldest. */
const MAX = 160;

interface Coin {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  spin: number;
  age: number;
  landed: boolean;
  bounces: number;
}

export class CoinShower {
  private readonly coins: Coin[] = [];
  private readonly geometry = new THREE.CylinderGeometry(0.07, 0.07, 0.012, 18);
  private readonly material = toon('#ffc300', { emissive: '#6b4a00' });

  constructor(private readonly scene: THREE.Scene) {}

  get count(): number {
    return this.coins.length;
  }

  /**
   * `n` coins out of `from`, thrown toward `forward` and spread to the sides, landing on the floor at `floorY`.
   * `size` scales them and the throw with the cabinet (it is bigger in the overview); `up` is how hard they go up.
   */
  spawn(from: THREE.Vector3, forward: THREE.Vector3, floorY: number, n: number, size: number, up = 2.6) {
    const side = new THREE.Vector3(-forward.z, 0, forward.x);
    for (let i = 0; i < n; i++) {
      if (this.coins.length >= MAX) this.remove(this.coins[0]);
      const mesh = new THREE.Mesh(this.geometry, this.material);
      mesh.scale.setScalar(size);
      mesh.position.copy(from).add(new THREE.Vector3((Math.random() - 0.5) * 0.1, 0, (Math.random() - 0.5) * 0.1).multiplyScalar(size));
      mesh.rotation.set(Math.random() * 3, 0, Math.random() * 3);
      mesh.userData.floor = floorY;
      this.scene.add(mesh);
      const out = (0.5 + Math.random() * 1.5) * size ** 0.5;
      const vel = forward.clone().multiplyScalar(out).addScaledVector(side, (Math.random() - 0.5) * 1.8 * size ** 0.5);
      vel.y = (up * (0.6 + Math.random() * 0.7)) * size ** 0.5;
      this.coins.push({ mesh, vel, spin: 6 + Math.random() * 10, age: 0, landed: false, bounces: 0 });
    }
  }

  private remove(c: Coin) {
    this.scene.remove(c.mesh);
    const i = this.coins.indexOf(c);
    if (i >= 0) this.coins.splice(i, 1);
  }

  update(dt: number) {
    for (const c of [...this.coins]) {
      c.age += dt;
      const m = c.mesh;
      const rest = m.userData.floor + 0.006 * m.scale.x;
      if (!c.landed) {
        c.vel.y -= GRAVITY * dt;
        m.position.addScaledVector(c.vel, dt);
        m.rotation.x += c.spin * dt;
        if (m.position.y <= rest && c.vel.y < 0) {
          m.position.y = rest;
          c.bounces++;
          if (c.bounces >= 3 || Math.abs(c.vel.y) < 0.8) {
            c.landed = true;
            // Lying flat.
            m.rotation.set(0, m.rotation.y, 0);
          } else {
            c.vel.y *= -0.42;
            c.vel.x *= 0.6;
            c.vel.z *= 0.6;
          }
        }
      }
      if (c.age > LIFE) {
        const k = Math.max(0, 1 - (c.age - LIFE) / SHRINK);
        m.userData.size ??= m.scale.x;
        m.scale.setScalar(m.userData.size * k);
        if (k === 0) this.remove(c);
      }
    }
  }

  dispose() {
    for (const c of [...this.coins]) this.remove(c);
    this.geometry.dispose();
  }
}
