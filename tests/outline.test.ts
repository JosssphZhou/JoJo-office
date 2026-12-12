import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { drawsOutline, isSheet, smoothNormals } from '../src/client/core/outline';

// The toon outline (core/outline.ts): pushed out along normals smoothed over hard edges, so it doesn't
// split open at a box's corners, and none on sheets, so a plant's leaves aren't crossed with lines.

test("a box's outline normals meet at each corner: out along its diagonal, the same for all three faces there", () => {
  const box = new THREE.BoxGeometry(1, 1, 1);
  const smooth = smoothNormals(box);
  assert.ok(smooth, 'a box has its faces meeting at shared corners');
  const position = box.attributes.position;
  const corners = new Map<string, number[][]>();
  for (let i = 0; i < position.count; i++) {
    const key = [position.getX(i), position.getY(i), position.getZ(i)].join(',');
    corners.set(key, [...(corners.get(key) ?? []), [smooth[i * 3], smooth[i * 3 + 1], smooth[i * 3 + 2]]]);
  }
  assert.equal(corners.size, 8);
  const d = 1 / Math.sqrt(3);
  for (const [key, normals] of corners) {
    assert.equal(normals.length, 3, `three faces meet at ${key}`);
    const corner = key.split(',').map(Number);
    for (const n of normals) n.forEach((v, axis) => assert.ok(Math.abs(v - Math.sign(corner[axis]) * d) < 1e-6, `${key}: ${n}`));
  }
});

test("a leaf cut from a plane gets no outline, and a ball as small as the crown's pearls still does", () => {
  const leaf = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.12), new THREE.MeshToonMaterial());
  assert.equal(drawsOutline(leaf), false);
  assert.equal(drawsOutline(new THREE.Mesh(new THREE.SphereGeometry(0.02, 12, 8), new THREE.MeshToonMaterial())), true);
  assert.equal(drawsOutline(new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.06, 0.8), new THREE.MeshToonMaterial())), true, 'a desk top is no sheet');
});

/** Each primitive of each mesh in a binary glTF, as a geometry of its positions and triangles. */
function primitives(file: URL): { mesh: string; material: string; geo: THREE.BufferGeometry }[] {
  const b = readFileSync(file);
  const length = b.readUInt32LE(12);
  const gltf = JSON.parse(b.toString('utf8', 20, 20 + length));
  const bin = b.subarray(20 + length + 8);
  const read = (i: number) => {
    const a = gltf.accessors[i];
    const view = gltf.bufferViews[a.bufferView];
    const Kind = { 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }[a.componentType as 5123 | 5125 | 5126];
    const n = a.count * (a.type === 'VEC3' ? 3 : 1);
    const start = bin.byteOffset + (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
    return new Kind(bin.buffer.slice(start, start + n * Kind.BYTES_PER_ELEMENT));
  };
  return gltf.meshes.flatMap((m: { name: string; primitives: { attributes: { POSITION: number }; indices: number; material: number }[] }) =>
    m.primitives.map((p) => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(read(p.attributes.POSITION) as Float32Array, 3));
      geo.setIndex(new THREE.BufferAttribute(read(p.indices), 1));
      return { mesh: m.name, material: gltf.materials[p.material].name, geo };
    }),
  );
}

test("the floor plants' leaves are sheets, their pots and the ficus's trunk aren't", () => {
  const parts = primitives(new URL('../src/client/models/plants.glb', import.meta.url));
  const sheet = (mesh: string, material: string) => isSheet(parts.find((p) => p.mesh === mesh && p.material === material)!.geo);
  for (const species of ['monstera', 'ficus', 'snake_plant']) assert.equal(sheet(`${species}_leaves`, 'Leaf'), true, `${species}'s leaves`);
  // The succulent's are fleshy, and outlined like the pot they're in.
  assert.equal(sheet('succulent_leaves', 'Leaf'), false, "the succulent's leaves");
  for (const species of ['monstera', 'ficus', 'succulent']) assert.equal(sheet(species, 'Pot'), false, `${species}'s pot`);
  assert.equal(sheet('snake_plant', 'Glaze'), false, "the snake plant's pot");
  assert.equal(sheet('ficus_leaves', 'Bark'), false, "the ficus's trunk");
});
