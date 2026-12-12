import * as THREE from 'three';

// Which meshes get the toon outline, and the normals it's pushed out along (core/outline-effect.ts
// draws it). The outline is each mesh's back faces, pushed out past its edges: a sheet has no back
// to push (a leaf, a paper, a sign), so it gets none, and the push follows normals smoothed over the
// model's hard edges, so the outline doesn't split open at them.

/** Thinner than this (in its own units, under 1.2 cm at the office's scale) a mesh is a sheet. */
const SHEET = 0.012;

/**
 * Nothing unlit under `obj` (a screen, a glow) gets the outline. Its sheets (a sign, a board's face)
 * don't either, but that's for every mesh, wherever it is (see drawsOutline).
 */
export const noOutline = (obj: THREE.Object3D) =>
  obj.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const mat of mats) if (mat instanceof THREE.MeshBasicMaterial) mat.userData.outlineParameters = { visible: false };
  });

/**
 * Whether `mesh` gets the outline at all: not if it's marked off (`userData.outline = false`) or is a
 * sheet (see isSheet). Its materials can still each be off (`userData.outlineParameters.visible`,
 * see noOutline): a material is often shared (world/toon.ts), the leaves' green with a stalk's.
 */
export function drawsOutline(mesh: THREE.Mesh): boolean {
  return mesh.userData.outline !== false && !isSheet(mesh.geometry);
}

const sheets = new WeakMap<THREE.BufferGeometry, boolean>();

/**
 * Whether `geo` is a sheet, or sheets: flat or as good as (thinner than SHEET one way, and a tenth of
 * its size), or a bunch of thin plates bent every which way (a plant's leaves, see sheetShape).
 * Worked out once per geometry.
 */
export function isSheet(geo: THREE.BufferGeometry): boolean {
  let sheet = sheets.get(geo);
  if (sheet === undefined) {
    if (!geo.boundingBox) geo.computeBoundingBox();
    const size = geo.boundingBox!.getSize(new THREE.Vector3());
    const thin = Math.min(size.x, size.y, size.z);
    const shape = sheetShape(geo);
    sheet = (thin < SHEET && thin < Math.max(size.x, size.y, size.z) / 10) || (shape.thickness < SHEET * 1.5 && shape.roundness < 0.02);
    sheets.set(geo, sheet);
  }
  return sheet;
}

/**
 * How thick `geo` is on average (twice its volume over its area: a plate's thickness, two thirds of
 * a ball's radius), and how round (36π·volume²/area³: a ball's 1, a cube's about 0.5, a plate a
 * tenth as thick as it's wide about 0.05). The volume is measured from the middle of its bounds, so an
 * open shell (hair, a crown's band) counts the space it wraps round.
 */
export function sheetShape(geo: THREE.BufferGeometry): { thickness: number; roundness: number } {
  const position = geo.attributes.position;
  const index = geo.index;
  const count = index ? index.count : position.count;
  if (!geo.boundingBox) geo.computeBoundingBox();
  const mid = geo.boundingBox!.getCenter(new THREE.Vector3());
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const cross = new THREE.Vector3();
  let volume = 0;
  let area = 0;
  for (let t = 0; t + 2 < count; t += 3) {
    const [i, j, k] = index ? [index.getX(t), index.getX(t + 1), index.getX(t + 2)] : [t, t + 1, t + 2];
    a.fromBufferAttribute(position, i).sub(mid);
    b.fromBufferAttribute(position, j).sub(mid);
    c.fromBufferAttribute(position, k).sub(mid);
    volume += a.dot(cross.crossVectors(b, c)) / 6;
    area += cross.subVectors(b, a).cross(c.sub(a)).length() / 2;
  }
  volume = Math.abs(volume);
  if (area < 1e-12) return { thickness: 0, roundness: 0 };
  return { thickness: (2 * volume) / area, roundness: (36 * Math.PI * volume * volume) / area ** 3 };
}

/** What each geometry's outline normals were worked out from: its positions then (see outlineNormals). */
const made = new WeakMap<THREE.BufferGeometry, { position: THREE.BufferAttribute | THREE.InterleavedBufferAttribute; version: number }>();

/**
 * Gives `geo` its `outlineNormal` attribute, if it hasn't one yet: its normals smoothed over where
 * its faces meet (see smoothNormals), or its own normals where they already are smooth. Worked out
 * once per geometry, however many meshes share it. One whose positions change after (the king's cape
 * as it bends) uses its own normals from then on, rather than working them out again every frame.
 */
export function outlineNormals(geo: THREE.BufferGeometry) {
  const position = geo.attributes.position;
  const normal = geo.attributes.normal;
  const was = made.get(geo);
  if (was && was.position === position && was.version === versionOf(position)) return;
  if (was) geo.setAttribute('outlineNormal', normal);
  else {
    const smooth = smoothNormals(geo);
    geo.setAttribute('outlineNormal', smooth ? new THREE.BufferAttribute(smooth, 3) : normal);
  }
  made.set(geo, { position, version: versionOf(position) });
}

/** How many times `a`'s numbers have been changed (an interleaved one's: its buffer's). */
export const versionOf = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) => ('isInterleavedBufferAttribute' in a ? a.data.version : a.version);

/**
 * `geo`'s normals averaged over the vertices at the same spot: each different face direction there
 * counts once, so a cube's corner points out along its diagonal however its faces are cut into
 * triangles. Where they cancel out (the two sides of a sheet) a vertex keeps its own. Null if no two
 * vertices share a spot: its normals are as smooth as they get.
 */
export function smoothNormals(geo: THREE.BufferGeometry): Float32Array | null {
  const position = geo.attributes.position;
  const normal = geo.attributes.normal;
  const n = position.count;
  if (!geo.boundingBox) geo.computeBoundingBox();
  const size = geo.boundingBox!.getSize(new THREE.Vector3());
  // Vertices closer than a hundred-thousandth of the model's size are the same spot.
  const step = Math.max(size.x, size.y, size.z, 1e-6) * 1e-5;
  const spots = new Map<string, number>();
  const spot = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const key = `${Math.round(position.getX(i) / step)},${Math.round(position.getY(i) / step)},${Math.round(position.getZ(i) / step)}`;
    let s = spots.get(key);
    if (s === undefined) spots.set(key, (s = spots.size));
    spot[i] = s;
  }
  if (spots.size === n) return null;
  const sum = new Float32Array(spots.size * 3);
  const counted = new Set<string>();
  for (let i = 0; i < n; i++) {
    const s = spot[i];
    const x = normal.getX(i);
    const y = normal.getY(i);
    const z = normal.getZ(i);
    const key = `${s}|${Math.round(x * 1000)},${Math.round(y * 1000)},${Math.round(z * 1000)}`;
    if (counted.has(key)) continue;
    counted.add(key);
    sum[s * 3] += x;
    sum[s * 3 + 1] += y;
    sum[s * 3 + 2] += z;
  }
  const out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const s = spot[i] * 3;
    let x = sum[s];
    let y = sum[s + 1];
    let z = sum[s + 2];
    if (Math.hypot(x, y, z) < 1e-4) [x, y, z] = [normal.getX(i), normal.getY(i), normal.getZ(i)];
    const len = Math.hypot(x, y, z) || 1;
    out[i * 3] = x / len;
    out[i * 3 + 1] = y / len;
    out[i * 3 + 2] = z / len;
  }
  return out;
}
