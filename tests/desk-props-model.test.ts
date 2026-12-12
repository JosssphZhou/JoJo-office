import test from 'node:test';
import assert from 'node:assert/strict';
import { Box3, Quaternion, Vector3 } from 'three';
import { openModel } from './glb';

// desk_props.glb (exported by blender/scripts/build_desk_props.py) against what world/office/props.ts counts on:
// the mug and each arrangement of books by name, each a root of its own standing on the desk at its origin,
// the materials it paints, and the old code-built knick-knacks' footprints, which keep them clear of the
// laptop, the holiday present and whoever dances on the desk.

const props = openModel('desk_props');
const { gltf, nodes, byName } = props;

const BOOKS = ['books_upright', 'books_leaning', 'books_stack'];
const PIECES = ['mug', ...BOOKS];

type Primitive = { attributes: Record<string, number>; material?: number; indices?: number };
const primitives = (name: string) => (gltf.meshes[nodes[byName(name)].mesh ?? -1]?.primitives ?? []) as Primitive[];
const materialOf = (p: Primitive) => gltf.materials?.[p.material ?? -1]?.name ?? '';

/** A piece's bounds, from its mesh's primitives (only those in `materials`, if given). */
function boundsOf(name: string, materials?: string[]): Box3 {
  const i = byName(name);
  const box = new Box3();
  assert.ok(primitives(name).length, `${name} has a mesh`);
  for (const p of primitives(name)) {
    if (materials && !materials.includes(materialOf(p))) continue;
    const a = gltf.accessors[p.attributes.POSITION];
    box.union(new Box3(new Vector3().fromArray(a.min!), new Vector3().fromArray(a.max!)).applyMatrix4(props.worldMatrix(i)));
  }
  return box;
}

const near = (a: number, b: number, tolerance = 0.005) => Math.abs(a - b) <= tolerance;
const fmt = (v: Vector3) => v.toArray().map((n) => n.toFixed(3)).join(', ');

test('each piece is a root node of its own, at the origin and facing +z as modelled, named once', () => {
  const names = nodes.map((n) => n.name ?? '');
  assert.deepEqual([...names].sort(), [...PIECES].sort(), 'only the pieces, each named once');
  for (const name of PIECES) {
    const i = byName(name);
    assert.equal(props.parentName(i), undefined, `${name} hangs from nothing`);
    const { at, turn } = props.placed(i);
    assert.ok(at.length() < 1e-4, `${name} is at ${fmt(at)}`);
    assert.ok(turn.angleTo(new Quaternion()) < 1e-4, `${name} isn't turned`);
    assert.ok(near(boundsOf(name).min.y, 0, 1e-3), `${name} stands on the desk at its origin (${boundsOf(name).min.y.toFixed(4)})`);
  }
});
