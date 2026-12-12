import test from 'node:test';
import assert from 'node:assert/strict';

import { Quaternion, Vector3 } from 'three';
import { openModel } from './glb';

// Model node names and parent relationships used by the scene.

const lounge = openModel('lounge');
const { nodes, byName } = lounge;

const PIECES = ['sofa', 'pillow', 'pouf', 'coffee_table'];

const fmt = (v: Vector3) => v.toArray().map((n) => n.toFixed(3)).join(', ');

test('it is four pieces, each a root node at the origin, facing +z as modelled', () => {
  const names = nodes.map((n) => n.name ?? '');
  assert.deepEqual([...names].sort(), [...PIECES].sort(), 'only the four pieces, each named once');
  for (const name of PIECES) {
    const i = byName(name);
    assert.equal(lounge.parentName(i), undefined, `${name} hangs from nothing`);
    const { at, turn } = lounge.placed(i);
    assert.ok(at.length() < 1e-4, `${name} is at ${fmt(at)}`);
    assert.ok(turn.angleTo(new Quaternion()) < 1e-4, `${name} isn't turned`);
  }
});
