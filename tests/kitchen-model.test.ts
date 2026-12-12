import test from 'node:test';
import assert from 'node:assert/strict';

import { openModel } from './glb';

// Model node names and parent relationships used by the scene.

const kitchen = openModel('kitchen');
const { byName } = kitchen;

const PARTS = ['counter', 'coffee_machine', 'fridge'];

test('it is three parts side by side, each its own root node, found by name', () => {
  for (const name of PARTS) {
    const i = byName(name);
    assert.ok(i >= 0, `a node called ${name}`);
    assert.equal(kitchen.parentName(i), undefined, `${name} hangs from nothing`);
  }
});
