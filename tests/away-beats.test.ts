import test from 'node:test';
import assert from 'node:assert/strict';
import { BALCONY, EXIT_DOOR, FLOOR, STREET_Y, streetBelow } from '../src/shared/layout.js';
import { BIKE_SPOT, DOOR_SPOT, RAILING_SPOT, after, along, beatFor, pathFor, pathLength, sceneFor, startNear, statusKey, whereIs } from '../src/client/features/away/beats.js';

// What the boss's figure acts out as their being away changes (features/away/show.ts), and where it
// goes: each way of stepping away, coming back from it, and what someone coming in late sees.

const atDoor = { x: DOOR_SPOT.x + 0.3, y: 0, z: DOOR_SPOT.z };
const atBike = { x: BIKE_SPOT.x - 0.4, y: STREET_Y, z: BIKE_SPOT.z + 0.8 };
const atAshtray = { x: -8.2, y: 0, z: BALCONY.maxZ - 0.6 };
const atDesk = { x: 2, y: 0, z: -3 };

test('where the figure is: by the door on the bottom floor only, by the bike in the garage, on the balcony, elsewhere, or not on your floor', () => {
  assert.equal(whereIs(atDoor, STREET_Y), 'door');
  assert.equal(whereIs({ ...atDoor, y: 0 }, streetBelow(2)), 'elsewhere', 'a floor up there is no door');
  assert.equal(whereIs(atBike, STREET_Y), 'bike');
  assert.equal(whereIs({ ...atBike, y: streetBelow(1) }, streetBelow(1)), 'bike', 'the garage under a floor further up');
  assert.equal(whereIs(atAshtray, STREET_Y), 'balcony');
  assert.equal(whereIs(atDesk, STREET_Y), 'elsewhere');
  assert.equal(whereIs(null, STREET_Y), 'absent');
});

test('each way of stepping away plays its own beat as it happens', () => {
  assert.equal(beatFor('here', 'out', 'door', true), 'leave-door', 'out of the front door');
  assert.equal(beatFor('here', 'ride', 'bike', true), 'ride-off', 'off on the bike');
  assert.equal(beatFor('here', 'smoke', 'balcony', true), 'to-railing', 'over to the railing to smoke');
  assert.equal(after('to-railing'), 'lean', 'and stays there leaning, smoking');
  assert.equal(beatFor('here', 'idle', 'elsewhere', true), 'doze', 'gone quiet: asleep where they are');
  assert.equal(beatFor('here', 'ride', 'door', true), 'leave-door', "the door's Ride walks out of the door: the bike is a floor down");
  assert.equal(beatFor('here', 'out', 'elsewhere', true), 'slip-away');
});

test('coming back undoes each of them', () => {
  assert.equal(beatFor('out', 'here', 'door', true), 'back-door');
  assert.equal(beatFor('ride', 'here', 'bike', true), 'ride-back');
  assert.equal(beatFor('ride', 'here', 'door', true), 'back-door', 'left by the door, back by the door');
  assert.equal(beatFor('smoke', 'here', 'balcony', true), 'stub-out');
  assert.equal(beatFor('idle', 'here', 'elsewhere', true), 'wake');
  assert.equal(beatFor('out', 'here', 'elsewhere', true), 'appear');
});

test('someone coming in late, or reloading, sees how things are, not the walk that got them there', () => {
  assert.equal(beatFor('here', 'out', 'door', false), 'none');
  assert.equal(beatFor('here', 'ride', 'bike', false), 'none');
  assert.equal(beatFor('here', 'smoke', 'balcony', false), 'lean', 'already at the railing');
  assert.equal(beatFor('here', 'idle', 'elsewhere', false), 'doze', 'already asleep');
  assert.equal(beatFor('out', 'here', 'door', false), 'none');
  assert.equal(beatFor('here', 'smoke', 'absent', true), 'none', 'nobody to act it out off your floor');
  // And the scene: the sign while they're out, the bike gone while they ride, both back after.
  assert.deepEqual(sceneFor('out'), { sign: true, bike: true });
  assert.deepEqual(sceneFor('ride'), { sign: false, bike: false });
  assert.deepEqual(sceneFor('idle'), { sign: false, bike: true }, 'asleep at the desk is no sign on the door');
  assert.deepEqual(sceneFor('here'), { sign: false, bike: true });
});

test('the hint bar says what they are doing in a word the dictionary has', () => {
  assert.deepEqual((['here', 'smoke', 'out', 'ride', 'idle'] as const).map(statusKey), [null, 'Smoking', 'Out', 'Ride', 'Away from the computer']);
});

test('out of the door goes through the doorway and down the steps to the street, and back in comes the same way', () => {
  const out = pathFor('leave-door', atDoor, STREET_Y)!;
  assert.deepEqual(out[0], atDoor);
  // Through the west wall at the door, not through it anywhere else.
  const i = out.findIndex((p) => p.x < FLOOR.minX);
  assert.ok(i > 0 && Math.abs(out[i].z - EXIT_DOOR.u) < EXIT_DOOR.width / 2 && Math.abs(out[i - 1].z - EXIT_DOOR.u) < EXIT_DOOR.width / 2);
  assert.equal(out.at(-1)!.y, STREET_Y, 'down on the street');
  const back = pathFor('back-door', atDoor, STREET_Y)!;
  assert.deepEqual(back.at(-1), atDoor, 'back to where they left');
  assert.equal(back[0].y, STREET_Y);
});

test('the ride gets on at the bike, rides out of the garage and off along the street, and the ride back gets off by it', () => {
  const street = streetBelow(1);
  const from = { ...atBike, y: street };
  const off = pathFor('ride-off', from, street)!;
  assert.equal(off[0].ride, undefined, 'over to it on foot');
  const on = off.findIndex((p) => p.ride);
  assert.deepEqual([off[on].x, off[on].z], [BIKE_SPOT.x, BIKE_SPOT.z], 'onto it where it stands');
  assert.ok(off.slice(on).every((p) => p.ride && p.y === street), 'ridden from there, on the garage floor under your floor');
  assert.ok(off.at(-1)!.z > FLOOR.maxZ + 5, 'out of the garage');
  // Facing east, the way the bike stands, while getting on.
  const mounting = along(off, pathLength(off.slice(0, on + 1)) - 0.05);
  assert.ok(mounting.mount > 0 && mounting.mount < 1);
  assert.ok(Math.abs(mounting.heading - Math.PI / 2) < 0.6, `heading ${mounting.heading}`);
  const back = pathFor('ride-back', from, street)!;
  assert.deepEqual(back.at(-1), from);
  assert.ok(back[0].ride && back[0].z > FLOOR.maxZ + 5);
  assert.equal(along(back, pathLength(back)).ride, false, 'off it and on foot at the end');
});

test('to the railing and back, and a beat taken over halfway goes on from where the figure is', () => {
  const to = pathFor('to-railing', atAshtray, STREET_Y)!;
  assert.deepEqual(to.at(-1), { x: RAILING_SPOT.x, y: 0, z: RAILING_SPOT.z });
  assert.ok(RAILING_SPOT.z < BALCONY.maxZ && RAILING_SPOT.z > BALCONY.maxZ - 0.8, 'at the railing, a step back from it (how far: tests/away-railing.test.ts)');
  assert.deepEqual(pathFor('stub-out', atAshtray, STREET_Y)!.at(-1), atAshtray);
  assert.equal(pathFor('doze', atDesk, STREET_Y), null);
  // Back while still on the steps on the way out: in from there, not from the street.
  const back = pathFor('back-door', atDoor, STREET_Y)!;
  const onSteps = along(pathFor('leave-door', atDoor, STREET_Y)!, 4).at;
  const joined = startNear(back, onSteps);
  assert.deepEqual(joined[0], { ...onSteps, ride: undefined });
  assert.deepEqual(joined.at(-1), atDoor);
  assert.ok(pathLength(joined) < pathLength(back));
});
