import test from 'node:test';
import assert from 'node:assert/strict';
import { Quaternion, Vector3 } from 'three';
import { openModel } from './glb';

// Model node names and parent relationships used by the scene.

const plants = openModel('plants');
const { nodes, byName } = plants;

const FLOOR = ['monstera', 'snake_plant', 'ficus'];
const SPECIES = [...FLOOR, 'succulent'];

const fmt = (v: Vector3) => v.toArray().map((n) => n.toFixed(3)).join(', ');

test('each species is its pot, a root node at the origin, with its leaves hung under it', () => {
  const names = nodes.map((n) => n.name ?? '');
  assert.deepEqual([...names].sort(), SPECIES.flatMap((s) => [s, `${s}_leaves`]).sort(), 'only the pots and their leaves, each named once');
  for (const species of SPECIES) {
    const pot = byName(species);
    assert.equal(plants.parentName(pot), undefined, `${species} hangs from nothing`);
    const leaves = byName(`${species}_leaves`);
    assert.equal(plants.parentName(leaves), species, `${species}_leaves hangs from its pot`);
    for (const i of [pot, leaves]) {
      const { at, turn } = plants.placed(i);
      assert.ok(at.length() < 1e-4, `${nodes[i].name} is at ${fmt(at)}`);
      assert.ok(turn.angleTo(new Quaternion()) < 1e-4, `${nodes[i].name} isn't turned: it faces +z as modelled`);
    }
  }
});
