import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildWing, type WingView } from '../src/client/world/office/wing';
import { WING, wingMinZ, WING_DESKS } from '../src/shared/layout';
import type { Collider, Interactable, DeskView } from '../src/client/world/types';

function office(body: (wing: WingView, group: THREE.Group, cols: Collider[], desks: Map<string, DeskView>) => void) {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const context = new Proxy({ measureText: () => ({ width: 10 }) }, { get: (o, k) => Reflect.get(o, k) ?? (() => {}) });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: () => ({ width: 0, height: 0, getContext: () => context }) } });
  try {
    const group = new THREE.Group(), cols: Collider[] = [], interactions: Interactable[] = [], desks = new Map<string, DeskView>();
    const mat = new THREE.MeshToonMaterial();
    const wing = buildWing(group, cols, interactions, desks, { wall: mat, trim: mat, planks: [] }, mat, mat, mat, { wetGlass: [] } as never);
    body(wing, group, cols, desks);
  } finally {
    if (original) Object.defineProperty(globalThis, 'document', original);
    else Reflect.deleteProperty(globalThis, 'document');
  }
}

test('neither the unbuilt nor the full back wall carries an expansion sign', () => office((wing) => {
  for (const level of [0, WING.rows]) {
    wing.set(level);
    const signs: THREE.Mesh[] = [];
    wing.sign.group.traverse(o => {
      if (o instanceof THREE.Mesh && [o.material].flat().some(m => (m as THREE.MeshBasicMaterial).map instanceof THREE.CanvasTexture)) signs.push(o);
    });
    assert.equal(signs.length, 0, 'expansion has no canvas sign on the wall');
  }
}));

test('approaching reveals two transparent desk-and-chair models; leaving, loft and full capacity hide them', () => office((wing, group, cols, desks) => {
  const preview = group.getObjectByName('expansion-preview');
  assert.ok(preview, 'the real wing builds a ghost preview');
  const x = (WING.minX + WING.maxX) / 2, z = wingMinZ(0) + 0.3;
  const tick = (pos: { x: number; y: number; z: number }, enabled = true) => wing.update(1, 0.1, pos, enabled);
  const count = cols.length;
  tick({ x, y: 0, z: z + 6 }); assert.equal(preview.visible, false);
  tick({ x, y: 0, z: z + 1.5 }); assert.equal(preview.visible, true);
  assert.equal(preview.children.length, 2);
  for (const ghost of preview.children) {
    assert.ok(ghost.getObjectByName('ghost-chair'), 'each preview has a chair');
    let meshes = 0;
    ghost.traverse(o => { if (o instanceof THREE.Mesh) { meshes++; for (const m of [o.material].flat()) assert.ok(m.transparent && m.opacity > 0 && m.opacity < 1 && !m.depthWrite); } });
    assert.ok(meshes >= 5, 'desk and chair geometry are built');
    const bounds = new THREE.Box3().setFromObject(ghost);
    assert.ok(bounds.max.y - bounds.min.y > 0.4 && bounds.max.z - bounds.min.z > 0.65, 'preview includes a tabletop and a full chair');
  }
  assert.equal(cols.length, count, 'ghosts add no collisions');
  assert.equal(desks.size, 0, 'ghosts are not usable seats');
  tick({ x, y: 3, z }); assert.equal(preview.visible, false);
  tick({ x, y: 0, z }, false); assert.equal(preview.visible, false);
  tick({ x, y: 0, z: z + 6 }); assert.equal(preview.visible, false);
  wing.set(1); wing.land(1);
  const real = desks.get(WING_DESKS[0].id)!;
  assert.ok(real.group.position.y > 0, 'new desks begin above ground');
  tick({ x, y: 0, z: wingMinZ(1) + 1 });
  assert.equal(preview.visible, true, 'preview follows the next expansion point');
  assert.equal(wing.sign.interactable.z, wingMinZ(1) + 0.3);
  wing.update(2, 1, { x, y: 0, z }, true);
  assert.equal(real.group.position.y, 0, 'new desks settle on the unchanged floor');
  wing.set(WING.rows); tick({ x, y: 0, z: wingMinZ(WING.rows) + 1 }); assert.equal(preview.visible, false);
}));
