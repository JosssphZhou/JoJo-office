// The little employee built of cubes, for the window (interior.ts): the bean with big eyes from the office
// (world/character/worker.ts), its headset, its antenna and lit bulb, a manager's clipboard in its hand. Each part
// is a solid shape; every cube whose middle falls inside one takes that part's color (the smaller part wins where
// two meet), and only the cubes on the outside are kept.
import * as THREE from 'three';
import { WINDOW_W, type Avatar } from './interior';

type Shape = (x: number, y: number, z: number) => number;

const sphere = (cx: number, cy: number, cz: number, r: number): Shape => (x, y, z) => Math.hypot(x - cx, y - cy, z - cz) - r;
/** Inside when below 0, roughly a distance: good enough to fill cubes by. */
const ellipsoid = (cx: number, cy: number, cz: number, rx: number, ry: number, rz: number): Shape => (x, y, z) =>
  (Math.hypot((x - cx) / rx, (y - cy) / ry, (z - cz) / rz) - 1) * Math.min(rx, ry, rz);
const capsule = (a: THREE.Vector3Tuple, b: THREE.Vector3Tuple, r: number): Shape => (x, y, z) => {
  const [ax, ay, az] = a;
  const [bx, by, bz] = b;
  const [dx, dy, dz] = [bx - ax, by - ay, bz - az];
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy + (z - az) * dz) / (dx * dx + dy * dy + dz * dz)));
  return Math.hypot(x - ax - dx * t, y - ay - dy * t, z - az - dz * t) - r;
};
const box = (cx: number, cy: number, cz: number, hx: number, hy: number, hz: number, tilt = 0): Shape => (x, y, z) => {
  const c = Math.cos(tilt);
  const s = Math.sin(tilt);
  const lx = (x - cx) * c + (y - cy) * s;
  const ly = -(x - cx) * s + (y - cy) * c;
  return Math.max(Math.abs(lx) - hx, Math.abs(ly) - hy, Math.abs(z - cz) - hz);
};
/** The top half of a ring standing in the x-y plane. */
const arch = (cy: number, big: number, small: number): Shape => (x, y, z) =>
  y < cy ? 1 : Math.hypot(Math.hypot(x, y - cy) - big, z) - small;

interface Part {
  shape: Shape;
  color: string;
  /** Glows: drawn in its own color whatever the light. */
  lit?: boolean;
}

/** The figure in the office's units (meters, feet at the bottom, facing +z), smaller parts later. */
function parts(skin: string): Part[] {
  const ink = '#2b2d42';
  const paper = '#fff8ea';
  return [
    { shape: capsule([0, 0.42, 0], [0, 0.7, 0], 0.28), color: skin },
    { shape: ellipsoid(-0.13, 0.12, 0.05, 0.085, 0.06, 0.1), color: skin },
    { shape: ellipsoid(0.13, 0.12, 0.05, 0.085, 0.06, 0.1), color: skin },
    { shape: capsule([-0.29, 0.56, 0.04], [-0.37, 0.36, 0.08], 0.062), color: skin },
    { shape: capsule([0.29, 0.56, 0.04], [0.36, 0.38, 0.1], 0.062), color: skin },
    // The clipboard in its right hand: a brown board, the paper on it, lines of writing and the clip.
    { shape: box(0.45, 0.5, 0.17, 0.115, 0.15, 0.02, -0.16), color: '#b9875e' },
    { shape: box(0.452, 0.49, 0.19, 0.095, 0.125, 0.012, -0.16), color: paper },
    ...[0.53, 0.47, 0.41].map((y, i) => ({ shape: box(0.45 + (y - 0.49) * 0.16 - (i === 2 ? 0.025 : 0), y, 0.205, i === 2 ? 0.045 : 0.07, 0.012, 0.008, -0.16), color: '#8d99ae' })),
    { shape: box(0.47, 0.645, 0.2, 0.045, 0.025, 0.02, -0.16), color: '#9aa3b0' },
    // Cheeks and a small smile.
    { shape: ellipsoid(-0.19, 0.6, 0.2, 0.05, 0.03, 0.06), color: '#ff8f8f' },
    { shape: ellipsoid(0.19, 0.6, 0.2, 0.05, 0.03, 0.06), color: '#ff8f8f' },
    { shape: ellipsoid(0, 0.585, 0.275, 0.035, 0.016, 0.03), color: '#6b2c1f' },
    // Big eyes: whites, pupils, a glint in each.
    { shape: ellipsoid(-0.115, 0.71, 0.225, 0.1, 0.108, 0.075), color: '#ffffff' },
    { shape: ellipsoid(0.115, 0.71, 0.225, 0.1, 0.108, 0.075), color: '#ffffff' },
    { shape: sphere(-0.108, 0.7, 0.29, 0.064), color: '#1d1d1d' },
    { shape: sphere(0.122, 0.7, 0.29, 0.064), color: '#1d1d1d' },
    { shape: sphere(-0.128, 0.728, 0.34, 0.024), color: '#ffffff' },
    { shape: sphere(0.102, 0.728, 0.34, 0.024), color: '#ffffff' },
    // The headset: the band over the top, a cup on each side, the antenna and its bulb.
    { shape: arch(0.7, 0.3, 0.024), color: '#3b3f5c' },
    { shape: ellipsoid(-0.3, 0.7, 0, 0.055, 0.09, 0.09), color: ink },
    { shape: ellipsoid(0.3, 0.7, 0, 0.055, 0.09, 0.09), color: ink },
    { shape: capsule([0, 0.98, 0], [0, 1.13, 0], 0.024), color: ink },
    { shape: sphere(0, 1.2, 0, 0.085), color: '#ffd166', lit: true },
  ];
}

/** The size of a cube, in the office's meters: about thirty-six cubes from its feet to the top of its bulb. */
const CUBE = 0.034;

const hash = (i: number, j: number, k: number) => {
  const h = Math.sin(i * 127.1 + j * 311.7 + k * 74.7) * 43758.5453;
  return h - Math.floor(h);
};

export function voxelEmployee(skin = '#e8875f'): Avatar {
  const all = parts(skin);
  const [x0, x1, y0, y1, z0, z1] = [-0.42, 0.6, 0.04, 1.32, -0.34, 0.36];
  const nx = Math.ceil((x1 - x0) / CUBE);
  const ny = Math.ceil((y1 - y0) / CUBE);
  const nz = Math.ceil((z1 - z0) / CUBE);
  const which = new Int16Array(nx * ny * nz).fill(-1);
  const at = (i: number, j: number, k: number) => (i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz ? -1 : which[(k * ny + j) * nx + i]);
  for (let k = 0; k < nz; k++)
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const [x, y, z] = [x0 + (i + 0.5) * CUBE, y0 + (j + 0.5) * CUBE, z0 + (k + 0.5) * CUBE];
        for (let p = all.length - 1; p >= 0; p--)
          if (all[p].shape(x, y, z) < 0) {
            which[(k * ny + j) * nx + i] = p;
            break;
          }
      }
  // Only the cubes with a side open to the air.
  const shown: { i: number; j: number; k: number; p: number }[] = [];
  let lo = [Infinity, Infinity];
  let hi = [-Infinity, -Infinity];
  for (let k = 0; k < nz; k++)
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const p = at(i, j, k);
        if (p < 0) continue;
        lo = [Math.min(lo[0], i), Math.min(lo[1], j)];
        hi = [Math.max(hi[0], i), Math.max(hi[1], j)];
        if (at(i - 1, j, k) >= 0 && at(i + 1, j, k) >= 0 && at(i, j - 1, k) >= 0 && at(i, j + 1, k) >= 0 && at(i, j, k - 1) >= 0 && at(i, j, k + 1) >= 0) continue;
        shown.push({ i, j, k, p });
      }
  const tall = (hi[1] - lo[1] + 1) * CUBE;
  const scale = (0.86 * WINDOW_W) / tall;
  const mid = [x0 + ((lo[0] + hi[0] + 1) / 2) * CUBE, y0 + ((lo[1] + hi[1] + 1) / 2) * CUBE];
  const geometry = new THREE.BoxGeometry(CUBE, CUBE, CUBE);
  const solid = new THREE.MeshLambertMaterial();
  const glowing = new THREE.MeshBasicMaterial();
  const group = new THREE.Group();
  const meshes: THREE.InstancedMesh[] = [];
  for (const lit of [false, true]) {
    const mine = shown.filter((v) => !!all[v.p].lit === lit);
    if (!mine.length) continue;
    const mesh = new THREE.InstancedMesh(geometry, lit ? glowing : solid, mine.length);
    const m = new THREE.Matrix4();
    const color = new THREE.Color();
    mine.forEach((v, n) => {
      m.makeTranslation(x0 + (v.i + 0.5) * CUBE - mid[0], y0 + (v.j + 0.5) * CUBE - mid[1], z0 + (v.k + 0.5) * CUBE);
      mesh.setMatrixAt(n, m);
      // Each cube a shade off its neighbours, as a hand-made model is.
      color.set(all[v.p].color).multiplyScalar(0.95 + hash(v.i, v.j, v.k) * 0.1);
      mesh.setColorAt(n, color);
    });
    group.add(mesh);
    meshes.push(mesh);
  }
  group.scale.setScalar(scale);
  return {
    object: group,
    reach: 0.75,
    dispose() {
      geometry.dispose();
      solid.dispose();
      glowing.dispose();
      meshes.forEach((m) => m.dispose());
    },
  };
}
