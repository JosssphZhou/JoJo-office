import * as THREE from 'three';
import type { Collider } from './types';
import { mesh, toon } from './toon';

/*
 * The odds and ends that make a vault a dungeon (see dungeon.ts): heaps of straw, barrels and a crate,
 * a bucket, and chains, on the walls and hanging from the beams. Each piece is a few plain meshes put
 * into whatever group it's handed, which the dungeon merges by material: however many there are, they
 * cost a handful of draw calls.
 */

const STRAW = toon('#c9a95e');
const STRAW_DARK = toon('#a18548');
const STAVES = toon('#6e4a2a');

/** A little randomness that's the same every time, so every browser sees the same heaps. */
export function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** A heap of straw `size` across at (x, y, z): a low lumpy mound, and loose stalks round it. */
export function strawHeap(into: THREE.Object3D, x: number, y: number, z: number, size: number, rand: () => number) {
  const mound = mesh(new THREE.IcosahedronGeometry(size / 2, 1), rand() < 0.5 ? STRAW : STRAW_DARK, x, y, z, false);
  mound.scale.set(1, 0.32, 0.8 + rand() * 0.3);
  mound.rotation.y = rand() * Math.PI;
  into.add(mound);
  const top = mesh(new THREE.IcosahedronGeometry(size / 3.2, 0), STRAW, x + (rand() - 0.5) * size * 0.3, y + size * 0.1, z + (rand() - 0.5) * size * 0.3, false);
  top.scale.set(1, 0.45, 1);
  into.add(top);
  for (let k = 0; k < 7; k++) {
    const a = rand() * Math.PI * 2;
    const r = size * (0.45 + rand() * 0.25);
    const stalk = mesh(new THREE.BoxGeometry(0.22 + rand() * 0.15, 0.015, 0.02), k % 2 ? STRAW : STRAW_DARK, x + Math.cos(a) * r, y + 0.01, z + Math.sin(a) * r, false);
    stalk.rotation.y = rand() * Math.PI;
    into.add(stalk);
  }
}

/** An iron chain hanging `length` down from (x, y, z), its links turned alternately; with a manacle on the end. */
export function chain(into: THREE.Object3D, iron: THREE.Material, x: number, y: number, z: number, length: number, rotY = 0, manacle = true) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = rotY;
  const step = 0.075;
  const link = new THREE.TorusGeometry(0.04, 0.011, 4, 8);
  for (let i = 0; i * step < length; i++) {
    const l = mesh(link, iron, 0, -0.04 - i * step, 0, false);
    l.rotation.y = i % 2 ? Math.PI / 2 : 0;
    l.scale.set(1, 1.35, 1);
    g.add(l);
  }
  if (manacle) {
    const cuff = mesh(new THREE.TorusGeometry(0.08, 0.022, 5, 10), iron, 0, -length - 0.1, 0, false);
    g.add(cuff);
  }
  into.add(g);
}

/** A ring bolted to a wall at (x, y, z), facing `rotY`, a short chain and manacle hanging off it. */
export function wallShackle(into: THREE.Object3D, iron: THREE.Material, x: number, y: number, z: number, rotY: number, length = 0.32) {
  const plate = mesh(new THREE.BoxGeometry(0.14, 0.14, 0.05), iron, x, y, z, false);
  plate.rotation.y = rotY;
  into.add(plate);
  chain(into, iron, x + Math.sin(rotY) * 0.05, y, z + Math.cos(rotY) * 0.05, length, rotY);
}

/** A barrel standing at (x, y, z): bellied staves, iron hoops, a lid. In the way, up to its lid. */
export function barrel(into: THREE.Object3D, mats: { iron: THREE.Material; woodDark: THREE.Material }, colliders: Collider[], x: number, y: number, z: number, rotY: number) {
  const h = 0.92;
  const body = new THREE.LatheGeometry(
    [
      [0.25, 0],
      [0.3, h * 0.25],
      [0.32, h * 0.5],
      [0.3, h * 0.75],
      [0.25, h],
    ].map(([r, v]) => new THREE.Vector2(r, v)),
    10,
  );
  const b = mesh(body, STAVES, x, y, z);
  b.rotation.y = rotY;
  into.add(b);
  into.add(mesh(new THREE.CylinderGeometry(0.235, 0.235, 0.03, 10), mats.woodDark, x, y + h - 0.01, z, false));
  for (const [v, r] of [
    [0.12, 0.285],
    [0.8, 0.285],
    [0.46, 0.325],
  ]) {
    const hoop = mesh(new THREE.TorusGeometry(r, 0.018, 4, 14), mats.iron, x, y + v, z, false);
    hoop.rotation.x = Math.PI / 2;
    into.add(hoop);
  }
  colliders.push({ minX: x - 0.3, maxX: x + 0.3, minZ: z - 0.3, maxZ: z + 0.3, top: y + h, bottom: y });
}

/** A crate `s` on a side at (x, y, z), turned `rotY`: boards, with a darker frame. */
export function crate(into: THREE.Object3D, mats: { wood: THREE.Material; woodDark: THREE.Material }, colliders: Collider[], x: number, y: number, z: number, s: number, rotY: number) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = rotY;
  g.add(mesh(new THREE.BoxGeometry(s, s, s), mats.wood, 0, s / 2, 0));
  for (const [sx, sz] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ]) {
    g.add(mesh(new THREE.BoxGeometry(0.06, s + 0.01, 0.06), mats.woodDark, (sx * (s - 0.05)) / 2, s / 2, (sz * (s - 0.05)) / 2, false));
  }
  for (const side of [-1, 1]) {
    const brace = mesh(new THREE.BoxGeometry(s * 1.25, 0.06, 0.02), mats.woodDark, 0, s / 2, (side * (s + 0.02)) / 2, false);
    brace.rotation.z = Math.PI / 4;
    g.add(brace);
  }
  into.add(g);
  const r = (s / 2) * Math.SQRT2;
  colliders.push({ minX: x - r, maxX: x + r, minZ: z - r, maxZ: z + r, top: y + s, bottom: y });
}

/** A wooden bucket at (x, y, z), with an iron handle. */
export function bucket(into: THREE.Object3D, mats: { iron: THREE.Material }, x: number, y: number, z: number) {
  into.add(mesh(new THREE.CylinderGeometry(0.17, 0.13, 0.3, 9), STAVES, x, y + 0.15, z));
  for (const v of [0.05, 0.25]) {
    const hoop = mesh(new THREE.TorusGeometry(v < 0.1 ? 0.14 : 0.165, 0.012, 4, 12), mats.iron, x, y + v, z, false);
    hoop.rotation.x = Math.PI / 2;
    into.add(hoop);
  }
  const handle = mesh(new THREE.TorusGeometry(0.16, 0.01, 4, 12, Math.PI), mats.iron, x, y + 0.3, z, false);
  handle.rotation.y = 0.6;
  into.add(handle);
}
