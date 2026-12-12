import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { PlayerController } from '../src/client/player/index.js';
import { FLOOR, SLAB, SEATING_BY_ID, seatPlace } from '../src/shared/layout.js';
import type { Collider } from '../src/client/world/types.js';
import { Climber } from '../src/client/features/climbing/controller.js';

function setup(t: TestContext, colliders: Collider[] = []) {
  const win = new EventTarget();
  const doc = Object.assign(new EventTarget(), { pointerLockElement: null as EventTarget | null, exitPointerLock() { this.pointerLockElement = null; } });
  const dom = Object.assign(new EventTarget(), { requestPointerLock() {} });
  for (const [name, value] of Object.entries({ window: win, document: doc, navigator: { userActivation: { isActive: true } } })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => previous ? Object.defineProperty(globalThis, name, previous) : Reflect.deleteProperty(globalThis, name));
  }
  const camera = new THREE.PerspectiveCamera();
  const player = new PlayerController(camera, dom as unknown as HTMLElement, [{ ...FLOOR, bottom: -SLAB, top: 0 }, ...colliders]);
  player.pos.set(0, 0, 0);
  player.camYaw = 0;
  const dispatch = (target: EventTarget, type: string, fields = {}) => {
    const e = new Event(type);
    Object.assign(e, fields);
    target.dispatchEvent(e);
  };
  return { player, camera, win, doc, dom, dispatch };
}

test('switching to first person preserves the orbit viewing pitch', t => {
  const { player } = setup(t);
  player.camPitch = 0.6;
  player.setView('first');
  assert.equal(player.lookPitch, -0.6);
});

test('switching back while seated preserves the direction being viewed', t => {
  const { player } = setup(t);
  player.sit(seatPlace(SEATING_BY_ID.get('couch')!, 0));
  player.setView('first');
  player.camYaw = 0.7;
  player.lookPitch = -0.5;
  player.update(1 / 60); // Sitting keeps the body pointed at the seat, independently of the head.
  player.setView('third');
  assert.equal(player.camYaw, 0.7);
  assert.equal(player.camPitch, 0.5);
});

test('a first-person lock arriving after switching to third is released', t => {
  const { player, doc, dom, dispatch } = setup(t);
  player.setView('first');
  player.lock(); // Browser request is still pending when Settings switches back.
  player.setView('third');
  doc.pointerLockElement = dom;
  dispatch(doc, 'pointerlockchange');
  assert.equal(player.locked, false);
});

test('opening a modal cancels an in-progress third-person orbit', t => {
  const { player, dom, win, dispatch } = setup(t);
  dispatch(dom, 'pointerdown', { clientX: 100, clientY: 100, pointerType: 'mouse', button: 0 });
  player.enabled = false;
  player.clearKeys(); // The real modal focus handler clears controls on every open/close.
  player.yieldMouse();
  dispatch(win, 'pointermove', { clientX: 150, clientY: 150 });
  assert.equal(player.camYaw, 0);
  player.enabled = true;
  dispatch(win, 'pointermove', { clientX: 200, clientY: 200 });
  assert.equal(player.camYaw, 0, 'closing must not resume a stale drag');
});

test('third-person camera stays on the player side of an interior wall, including easing', t => {
  const wall: Collider = { minX: -3, maxX: 3, minZ: 2, maxZ: 2.2, top: 99 };
  const { player, camera } = setup(t, [wall]);
  player.updateCamera(true);
  assert.ok(camera.position.z < wall.minZ, `camera beyond wall at ${camera.position.toArray()}`);
  // A prior activity or floor can leave the rendered camera across the wall.
  camera.position.set(0, 2, 6);
  player.updateCamera();
  assert.ok(camera.position.z < wall.minZ, 'easing cannot reintroduce an obstruction');
});

test('climbing to the next floor does not turn a downward orbit into an upward view', t => {
  const { player, camera, win, dispatch } = setup(t);
  const climber = new Climber(player, { floorThere: () => 'Another floor', travel() {}, sound() {}, done() {} });
  climber.grabLadder();
  dispatch(win, 'keydown', { code: 'KeyW' });
  for (let i = 0; i < 180; i++) player.update(1 / 60);
  assert.equal(climber.ladder?.waiting, true, 'must reach the real floor transition');
  assert.ok(camera.position.y > player.pos.y + 1.3, `camera below head at ${camera.position.y}, feet ${player.pos.y}`);
});
