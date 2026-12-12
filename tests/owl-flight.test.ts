// The owl's flight (client/features/owl/flight.ts) as the floor you're on sees it: an errand on your
// floor it flies to the desk and back, one on another floor out of the building and back.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { planTrip, pose, PHASES, DROP_AT, type Places } from '../src/client/features/owl/flight.js';
import type { OwlTrip } from '../src/shared/protocol/owl.js';

const home = { at: new THREE.Vector3(12, 4.15, 10), yaw: -2.3 };
const desk = { at: new THREE.Vector3(-5, 0.78, -3.5), yaw: 0, letter: { at: new THREE.Vector3(-5.2, 0.78, -3.2), yaw: 0 } };
const places: Places = {
  home,
  loftDoor: [new THREE.Vector3(10, 4.5, 12), new THREE.Vector3(8, 4.2, 12)],
  away: [new THREE.Vector3(2, 3, 11), new THREE.Vector3(-4, 1.6, 12.8), new THREE.Vector3(-5, 8, 24)],
  desk: (stop) => (stop.deskId ? desk : null),
  board: { at: new THREE.Vector3(2, 3.4, -10), radius: 1.5 },
  mailbox: { at: new THREE.Vector3(-4.6, 1.2, -9.2), yaw: 0 },
};
const trip = (errand: OwlTrip['errand'], floors: string[]): OwlTrip => ({ id: 1, errand, stops: floors.map((floor, i) => ({ floor, workerId: `w${i}`, deskId: i ? `desk-${i}` : 'desk-6' })), ms: 13_000, elapsed: 0 });
const stayAt = PHASES.takeoff + PHASES.out + 0.5;

test('a delivery on your floor lands on the desk and leaves the letter there', () => {
  const [f] = planTrip(trip('deliver', ['p']), 'p', places).flights;
  assert.equal(f.stay.kind, 'desk');
  const there = pose(f, home, stayAt, places);
  assert.ok(there.visible && there.at.distanceTo(desk.at) < 1e-6);
  assert.equal(there.letter, true, 'still in its beak as it lands');
  const after = pose(f, home, PHASES.takeoff + PHASES.out + DROP_AT + 0.1, places);
  assert.equal(after.letter, false);
  assert.equal(after.dropped, true);
  const back = pose(f, home, 12.9, places);
  assert.ok(back.visible && back.at.distanceTo(home.at) < 1e-6, 'home again at the end');
});

test('an errand on another floor flies out of the building, and is out of sight while it is there', () => {
  for (const errand of ['deliver', 'review', 'merge'] as const) {
    const [f] = planTrip(trip(errand, ['other']), 'p', places).flights;
    assert.equal(f.stay.kind, 'away', errand);
    assert.equal(pose(f, home, stayAt, places).visible, false, errand);
    assert.equal(pose(f, home, 0, places).visible, true, `${errand}: it leaves from home`);
  }
});

test('a merge nobody did on a floor circles the PR board on whichever floor you are on', () => {
  const merge: OwlTrip = { id: 2, errand: 'merge', stops: [{ floor: '' }], ms: 15_000, elapsed: 0 };
  const [f] = planTrip(merge, 'p', places).flights;
  assert.equal(f.stay.kind, 'circle');
  const p = pose(f, home, stayAt, places);
  assert.ok(Math.abs(p.at.clone().setY(0).distanceTo(places.board.at.clone().setY(0)) - 1.5) < 0.01);
});

test('several letters at once: the owl takes the one for your floor, smaller owls the rest', () => {
  const plan = planTrip(trip('deliver', ['other', 'p', 'other', 'other', 'other', 'other']), 'p', places);
  assert.equal(plan.flights.length, 5, 'the owl and at most four smaller ones');
  assert.equal(plan.flights[0].scale, 1);
  assert.equal(plan.flights[0].stay.kind, 'desk', 'the letter for this floor goes with the owl itself');
  assert.ok(plan.flights.slice(1).every((f) => f.scale < 1 && f.stay.kind === 'away'));
});

test('a posted letter: the owl flies out empty, takes it from the letter box, and carries it home', () => {
  const collect: OwlTrip = { id: 3, errand: 'collect', stops: [{ floor: 'p' }], ms: 12_000, elapsed: 0 };
  const [f] = planTrip(collect, 'p', places).flights;
  assert.equal(f.stay.kind, 'desk');
  assert.equal(pose(f, home, PHASES.takeoff + 1, places).letter, false, 'nothing in its beak on the way there');
  const landed = pose(f, home, PHASES.takeoff + PHASES.out + 0.2, places);
  assert.ok(landed.at.distanceTo(places.mailbox.at) < 1e-6, 'on the letter box');
  assert.equal(landed.letter, false, 'not yet taken');
  assert.equal(pose(f, home, PHASES.takeoff + PHASES.out + DROP_AT + 0.1, places).letter, true, 'taken out of the slot');
  const homeward = pose(f, home, 12 - PHASES.settle - PHASES.back / 2, places);
  assert.ok(homeward.visible && homeward.letter, 'carried home');
  assert.ok(pose(f, home, 11.99, places).at.distanceTo(home.at) < 1e-6, 'home at the end');
  // Posted on another floor it goes out of the building; posted where nobody knows, it comes to yours.
  assert.equal(planTrip(collect, 'other', places).flights[0].stay.kind, 'away');
  assert.equal(planTrip({ ...collect, stops: [{ floor: '' }] }, 'other', places).flights[0].stay.kind, 'desk');
});
