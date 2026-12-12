// Calling the owl over (client/features/owl/call.ts): it drops the errand it's on, flies to whoever
// called it (out of the loft through its door, never through a wall or the loft's floor), flies along by
// them as they walk, and flies home after a while with nobody using it.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CALL, OwlCall, callPath, type CallScene } from '../src/client/features/owl/call.js';
import { LOFT, STAIRS } from '../src/shared/layout.js';

const perch = { at: new THREE.Vector3(16.75, LOFT.y + 1.15, 8.8), yaw: -Math.PI / 2 };
/** A spot by someone in the hall, out by the desks, and one up in the loft's lounge. */
const hall = { at: new THREE.Vector3(-4, 1.25, -2), yaw: 0 };
const loft = { at: new THREE.Vector3(11, LOFT.y + 1.25, 6), yaw: 1 };

/** Flies the call frame by frame from `from` (s) to `to`, the scene from `scene(t)`; what it drew at each. */
function fly(call: OwlCall, from: number, to: number, scene: (t: number) => CallScene) {
  const drawn: { t: number; at: THREE.Vector3 | null; phase: string }[] = [];
  for (let t = from; t <= to + 1e-9; t += 1 / 60) {
    const p = call.step(t, scene(t));
    drawn.push({ t, at: p?.at.clone() ?? null, phase: call.phase });
  }
  return drawn;
}
const at = (owl: THREE.Vector3, target: typeof hall | null): CallScene => ({ owl: { at: owl, yaw: 0 }, target, home: perch });

test('from the perch to the hall it flies out of the loft by its door, never through a wall or the loft floor', () => {
  for (const [from, to] of [[perch.at, hall.at], [hall.at, perch.at]]) {
    const c = new THREE.CatmullRomCurve3(callPath(from, to), false, 'centripetal');
    const pts = c.getSpacedPoints(400);
    let crossings = 0;
    for (let i = 1; i < pts.length; i++) {
      const [a, b] = [pts[i - 1], pts[i]];
      // Across the loft's west wall at its height: only through the door at the top of the stairs.
      if ((a.x - LOFT.minX) * (b.x - LOFT.minX) < 0 && b.y > LOFT.y - 0.3) {
        crossings++;
        assert.ok(b.z > STAIRS.minZ && b.z < STAIRS.maxZ && b.y < LOFT.y + 2.3, `through the wall at z ${b.z.toFixed(2)}, y ${b.y.toFixed(2)}`);
      }
      // Over the loft's footprint it is either up in the loft or under its floor, never in the slab.
      if (b.x > LOFT.minX && b.x < LOFT.maxX && b.z > LOFT.minZ && b.z < LOFT.maxZ) assert.ok(b.y < LOFT.y - 0.25 || b.y > LOFT.y + 0.1, `in the loft floor at ${b.toArray().map((n) => n.toFixed(2))}`);
    }
    assert.equal(crossings, 1);
    assert.ok(pts[pts.length - 1].distanceTo(to) < 1e-6);
  }
});

test('called, it takes off after the whistle, gets to the caller within a couple of seconds, and follows them on the wing', () => {
  const call = new OwlCall();
  call.call('', 0);
  assert.equal(call.step(0.1, at(perch.at, hall)), null, 'still at home while the caller whistles');
  let owl = perch.at.clone();
  const drawn = fly(call, CALL.react, CALL.react + 3, (t) => {
    const s = at(owl, hall);
    return s;
  });
  const landed = drawn.find((d) => d.phase === 'beside')!;
  assert.ok(landed, 'it got there');
  assert.ok(landed.t - CALL.react <= 2.3, `took ${(landed.t - CALL.react).toFixed(2)} s`);
  // The caller walks on: it flies after them, a beat behind, not stuck to them.
  const walked = { at: hall.at.clone().add(new THREE.Vector3(3, 0, 1)), yaw: 0.5 };
  const after = fly(call, landed.t + 1 / 60, landed.t + 0.2, () => at(owl, walked));
  const soon = after.at(-1)!.at!;
  assert.ok(soon.distanceTo(walked.at) > 1, `still on its way after them, ${soon.distanceTo(walked.at).toFixed(2)} m off`);
  const caught = fly(call, landed.t + 0.2 + 1 / 60, landed.t + 3, () => at(owl, walked));
  assert.ok(caught.at(-1)!.at!.distanceTo(walked.at) < 0.3, 'caught up, circling the spot');
  // Hovering there it keeps its wings going: it never sits.
  const p = call.step(landed.t + 3 + 1 / 60, at(owl, walked))!;
  assert.equal(p.flapping, true);
  assert.equal(p.spread, 1);
  owl = p.at;
});

test('a caller who walks off while it is on its way is where it lands', () => {
  const call = new OwlCall();
  call.call('', 0);
  const moving = (t: number) => ({ at: hall.at.clone().add(new THREE.Vector3(t * 2, 0, 0)), yaw: 0 });
  let last: THREE.Vector3 | null = null;
  let t = 0;
  for (; t < 4 && call.phase !== 'beside'; t += 1 / 60) last = call.step(t, at(last ?? perch.at, moving(t)))?.at.clone() ?? last;
  assert.equal(call.phase, 'beside');
  assert.ok(last!.distanceTo(moving(t - 1 / 60).at) < 0.05);
});

test('nobody using it, it flies home; E keeps it longer', () => {
  const call = new OwlCall();
  call.call('', 0);
  fly(call, 0, 3, () => at(perch.at, loft));
  assert.equal(call.phase, 'beside');
  call.touch(10);
  assert.equal(fly(call, 3, 10 + CALL.stay - 0.1, () => at(perch.at, loft)).at(-1)!.phase, 'beside');
  const home = fly(call, 10 + CALL.stay, 10 + CALL.stay + 6, () => at(perch.at, loft));
  assert.ok(home.some((d) => d.phase === 'leaving'));
  assert.equal(call.phase, 'idle', 'home again, drawn as usual');
  const lastDrawn = home.filter((d) => d.at).at(-1)!.at!;
  assert.ok(lastDrawn.distanceTo(perch.at) < 0.05);
});

test('sent home by its caller (the call key again), it turns for home at once, from by them or on its way', () => {
  const call = new OwlCall();
  call.call('', 0);
  assert.equal(fly(call, 0, 4, () => at(perch.at, loft)).at(-1)!.phase, 'beside');
  call.home();
  const back = fly(call, 4, 9, () => at(perch.at, loft));
  assert.equal(back[0].phase, 'leaving', 'off the moment it is sent, not after it has stayed a while');
  assert.equal(call.phase, 'idle');
  assert.ok(back.filter((d) => d.at).at(-1)!.at!.distanceTo(perch.at) < 0.05, 'on its perch');
  call.call('', 10);
  fly(call, 10, 10.6, () => at(perch.at, hall));
  assert.equal(call.phase, 'coming');
  call.home();
  assert.equal(fly(call, 10.6, 10.7, () => at(perch.at, hall))[0].phase, 'leaving', 'on its way, it turns back');
  call.call('', 20);
  call.home();
  assert.equal(call.phase, 'idle', 'still waiting to set off, it stays home');
});

test('called while it is out on an errand, it turns back to the caller after the whistle, from where the errand has it', () => {
  const call = new OwlCall();
  call.call('', 0);
  const desk = new THREE.Vector3(-3, 0.8, -1);
  assert.equal(call.step(0.1, at(desk, hall)), null, 'the whistle first: the errand still draws it');
  const p = call.step(CALL.react + 0.05, at(desk, hall));
  assert.equal(call.phase, 'coming', 'busy with a letter for a desk, it comes all the same');
  assert.ok(p!.at.distanceTo(desk) < 0.2, 'it sets off from the desk it was at');
  const late = new OwlCall();
  late.call('', 0);
  late.step(CALL.react + 0.05, at(desk, null));
  assert.equal(late.phase, 'idle', 'the caller gone before it set off: nobody to come to');
});

test('the caller gone (another floor, or out of the office), it goes home', () => {
  const call = new OwlCall();
  call.call('bob', 0);
  fly(call, 0, 3, () => at(perch.at, hall));
  assert.equal(call.phase, 'beside');
  call.step(3.1, at(perch.at, null));
  assert.equal(call.phase, 'leaving');
});
