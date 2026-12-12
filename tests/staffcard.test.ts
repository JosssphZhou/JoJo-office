import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { nextAfter, titleOf } from '../src/client/features/staffcard/logic.js';
import { pickWorker } from '../src/client/features/staffcard/world.js';

test('the name on a card is the Chinese line over his head, else his name', () => {
  assert.equal(titleOf({ name: 'mgr-acme', topic: '工程经理' }), '工程经理');
  assert.equal(titleOf({ name: 'mgr-acme', topic: undefined }), 'mgr-acme');
  assert.equal(titleOf({ name: 'mgr-acme', topic: '' }), 'mgr-acme');
});

test('the next card to open goes round the waiting ones', () => {
  const list = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  assert.equal(nextAfter(list, undefined)?.id, 'a');
  assert.equal(nextAfter(list, 'a')?.id, 'b');
  assert.equal(nextAfter(list, 'c')?.id, 'a');
  assert.equal(nextAfter(list, 'gone')?.id, 'a', 'one that has answered since is not in the list');
  assert.equal(nextAfter([], 'a'), undefined);
});

/** A camera looking down at two people on the floor, and what a click at each of them is. */
function scene() {
  const camera = new THREE.PerspectiveCamera(34, 1.6, 0.1, 100);
  camera.position.set(0, 12, 8);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const person = (x: number, z: number) => {
    const root = new THREE.Group();
    root.position.set(x, 0, z);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.4, 0.6), new THREE.MeshBasicMaterial());
    body.position.y = 0.7;
    root.add(body);
    root.updateMatrixWorld(true);
    return { model: { root } };
  };
  const views = new Map([['left', person(-2, 0)], ['right', person(2, 0)]]);
  const at = (p: THREE.Vector3) => p.clone().project(camera);
  const ndc = (x: number, y: number) => at(new THREE.Vector3(x, y, 0));
  return { camera, views, ndc, size: { width: 1440, height: 900 } };
}

test('a click picks the employee drawn under it, and misses the floor between them', () => {
  const s = scene();
  const both = new Set(['left', 'right']);
  const pick = (x: number, y: number, ids = both) => {
    const p = s.ndc(x, y);
    return pickWorker(s.camera, s.views, ids, new THREE.Vector2(p.x, p.y), s.size);
  };
  assert.equal(pick(-2, 0.7), 'left');
  assert.equal(pick(2, 0.7), 'right');
  assert.equal(pick(0, 0), undefined);
  assert.equal(pick(2, 0.7, new Set(['left'])), undefined, 'only the ones that can be picked');
});

test('a click just beside a small employee still picks him, but not one far off', () => {
  const s = scene();
  const near = s.ndc(-2, 0.7);
  near.x += 30 / (s.size.width / 2); // 30 px to the side, off the 0.6 m body
  assert.equal(pickWorker(s.camera, s.views, new Set(['left']), new THREE.Vector2(near.x, near.y), s.size), 'left');
  const far = s.ndc(-2, 0.7);
  far.x += 200 / (s.size.width / 2);
  assert.equal(pickWorker(s.camera, s.views, new Set(['left']), new THREE.Vector2(far.x, far.y), s.size), undefined);
});

test('an employee whose model is hidden cannot be picked', () => {
  const s = scene();
  const p = s.ndc(-2, 0.7);
  assert.equal(pickWorker(s.camera, s.views, new Set(['left', 'right']), new THREE.Vector2(p.x, p.y), s.size), 'left');
  s.views.get('left')!.model.root.visible = false;
  assert.equal(pickWorker(s.camera, s.views, new Set(['left', 'right']), new THREE.Vector2(p.x, p.y), s.size), undefined);
});
