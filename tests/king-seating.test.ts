import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { measureSeat } from '../src/client/world/character/seat-surface';

// A cushion and backrest with independently varied dimensions, parent scale and facing.
for (const [height, depth, scale, turn] of [[.5, .8, 1, 0], [.8, 1.2, 1.3, Math.PI / 2]]) {
  test(`seat geometry controls the hips and knee at ${height}/${depth}/${scale}`, () => {
    const scene = new THREE.Scene();
    const seat = new THREE.Group();
    seat.position.set(4, 3, -2); seat.rotation.y = turn; seat.scale.setScalar(scale);
    seat.userData.interact = { kind: 'seat' };
    const cushion = new THREE.Mesh(new THREE.BoxGeometry(1, .12, depth));
    cushion.position.y = height - .06; seat.add(cushion);
    const back = new THREE.Mesh(new THREE.BoxGeometry(1, .7, .1));
    back.position.set(0, height + .35, -depth / 2); seat.add(back); scene.add(seat);
    const root = new THREE.Group(); root.position.copy(seat.position); root.rotation.y = turn; scene.add(root);
    const fit = measureSeat(root, height * scale);
    assert.ok(fit);
    assert.ok(Math.abs(fit.height - height * scale) < .01);
    assert.ok(Math.abs(fit.front - depth / 2 * scale) < .03);
    assert.ok(Math.abs(fit.back - (-depth / 2 + .05) * scale) < .03);
  });
}
test('without nearby furniture the geometry probe returns no seat', () => {
  const scene = new THREE.Scene(), root = new THREE.Group(); scene.add(root);
  assert.equal(measureSeat(root, .5), null);
});

for (const [incline, scale, turn] of [[.55, 1, 0], [.9, 1.2, 1.1]]) {
  test(`lounger measures its inclined back at ${incline}, including parent transforms`, () => {
    const scene = new THREE.Scene(), seat = new THREE.Group(), root = new THREE.Group();
    seat.position.set(3, 2, -4); seat.rotation.y = turn; seat.scale.set(1.1, scale, .9);
    seat.userData.interact = { kind: 'seat' };
    const cushion = new THREE.Mesh(new THREE.BoxGeometry(.7, .08, 1.3));
    cushion.position.set(0, .32, .45); seat.add(cushion);
    const back = new THREE.Mesh(new THREE.BoxGeometry(.66, .08, .8));
    back.position.set(0, .55, -.5); back.rotation.x = incline;
    back.userData.reclineBack = true; seat.add(back); scene.add(seat);
    root.position.copy(seat.position); root.rotation.y = turn; scene.add(root);
    const fit = measureSeat(root, .42 * scale);
    assert.ok(fit?.recline, 'marked lounger must return a measured back plane');
    const expected = Math.atan2(Math.cos(incline) / scale, Math.sin(incline) / .9);
    assert.ok(Math.abs(fit.recline.angle - expected) < .001);
    const normal = new THREE.Vector3(0, Math.cos(incline) / scale, Math.sin(incline) / .9).normalize();
    const point = new THREE.Vector3(...fit.recline.point);
    const center = new THREE.Vector3(0, .55 * scale, -.5 * .9);
    const thickness = .04 / Math.hypot(Math.cos(incline) / scale, Math.sin(incline) / .9);
    assert.ok(Math.abs(point.sub(center).dot(normal) - thickness) < .001, 'point lies on the actual front plane');
    back.userData.reclineBack = false;
    assert.equal(measureSeat(root, .42 * scale)?.recline, undefined, 'ordinary seats do not opt into reclining');
  });
}
