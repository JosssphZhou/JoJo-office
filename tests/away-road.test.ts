import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { FLOOR, ROAD, STREET_Y } from '../src/shared/layout';
import { nearLoop } from '../src/shared/scenic';

// Only the browser boundary is substituted: the real figures, scene, and away controller run below.
const canvas = new Proxy({ createLinearGradient: () => ({ addColorStop() {} }), createRadialGradient: () => ({ addColorStop() {} }), measureText: () => ({ width: 10 }) }, { get: (t, k) => Reflect.get(t, k) ?? (() => {}) });
Object.defineProperty(globalThis, 'document', { configurable: true, value: { documentElement: {}, createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => canvas }) } });
Object.defineProperty(globalThis, 'window', { configurable: true, value: globalThis });
(globalThis as any).getComputedStyle = () => ({ getPropertyValue: () => '' });
(globalThis as any).ProgressEvent ??= class extends Event { constructor(type: string, init: object = {}) { super(type); Object.assign(this, init); } };
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL) => {
  const url = String((input as Request).url ?? input);
  return url.startsWith('file:') ? new Response(readFileSync(new URL(url))) : realFetch(input);
}) as typeof fetch;
const { Person } = await import('../src/client/world/character');
const { BossShow } = await import('../src/client/features/away/show');
const { AwayScene, BIKE_SPOT } = await import('../src/client/features/away/world');

test('while away riding, the boss leaves the garage and keeps riding on the existing road', () => {
  const scene = new THREE.Scene();
  const street = new AwayScene(scene);
  const person = new Person('', '#4f86f7', { skin: 0, hair: 0, style: 0 });
  person.root.position.set(BIKE_SPOT.x - 0.4, STREET_Y, BIKE_SPOT.z + 0.8);
  scene.add(person.root);
  const show = new BossShow({ scene, street, puff: () => {}, figure: () => ({ person, mine: true }), dress: () => null, streetY: () => STREET_Y, stopSmoking: () => {} });
  show.change('ride', true);
  for (let frame = 0; frame < 60 * 50; frame++) show.tick(1 / 60, frame / 60);
  assert.ok(show.actor.active && show.actor.person.root.visible, 'still visibly riding after leaving, rather than being put away');
  const p = show.actor.position;
  assert.ok(p.z > FLOOR.maxZ + 5, `left the garage: ${p.toArray()}`);
  assert.equal(p.y, STREET_Y, 'wheels stay at road height');
  const road = nearLoop(p.x, p.z);
  const town = Math.abs(p.x) <= 110 && Math.abs(p.z - (ROAD.minZ + ROAD.maxZ) / 2) < 0.05;
  assert.ok(town || (road && road.off < 0.05), `on the existing road center, not another invented loop: ${p.toArray()}`);
  let laps = 0, previous = show.actor.progress;
  for (let frame = 0; frame < 60 * 600; frame++) {
    show.tick(1 / 60, 50 + frame / 60);
    if (show.actor.progress < previous) laps++;
    previous = show.actor.progress;
    if (frame % 12) continue;
    const p = show.actor.position, road = nearLoop(p.x, p.z);
    assert.ok(show.actor.active && show.actor.onBike, 'keeps riding through lap boundaries');
    assert.ok((Math.abs(p.x) <= 110 && Math.abs(p.z - 27) < 0.05) || (road && road.off < 0.05), `never leaves the asphalt center: ${p.toArray()}`);
  }
  assert.ok(laps >= 2, 'more than one complete lap, rather than a finite departure');
  const before = show.actor.position.clone();
  show.change('here', true);
  assert.ok(show.actor.position.distanceTo(before) < 0.001, 'return starts where they are, without a diagonal shortcut or teleport');
  for (let frame = 0; frame < 60 * 360 && show.actor.active; frame++) {
    const before = show.actor.position.clone();
    show.tick(1 / 60, 650 + frame / 60);
    assert.ok(show.actor.position.distanceTo(before) <= 5 / 60 + 0.001, 'return has no jump at the driveway or dismount');
  }
  assert.ok(!show.actor.active && !show.actor.onBike, 'home in the garage, off the bike');
  assert.ok(show.actor.position.distanceTo(person.root.position) < 0.001, 'walked back to where they left');
});
