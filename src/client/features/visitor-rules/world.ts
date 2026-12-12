import { guardGreeting, guardPass } from './greeting';
import { tr } from '../../i18n';
import * as THREE from 'three';
import type { SecurityPerson } from './guard-model';
import { createSecurityGuard } from './guard-model';
import type { Fixture } from '../../world/office/fixture';
import { mesh, roundedBox, textPlane, toon } from '../../world/toon';
import type { Collider } from '../../world/types';
import { GUARD_HALF_DEPTH, GUARD_HALF_WIDTH } from '../../../shared/guard-greeting';
import { BARRIER, GUARD_BOX, GUARD_POST, SIGN, SIGN_BOX } from './posts';

// The foot of the stairs: Security blocks the approach and steps aside for the signed-in boss.
// Everyone sees the same server-owned greeting; only a
// visitor is stopped there, by a barrier across the bottom step (see setBarrier). The server stops a visitor who gets past it anyway
// (visitor.blocked, see shared/visitor-rules.ts).

/** Both the posted guard and an extra escort use the same selected look and animation. */
export const securityGuard = createSecurityGuard;

/** Where a collider goes when it's not in the way of anyone. */
const PARKED = { minX: 1e6, maxX: 1e6, minZ: 1e6, maxZ: 1e6 } as const;
/** How close a visitor comes to the barrier before the guard turns to them. */
const WARN_NEAR = 1.4;

export interface StairGuard {
  person: SecurityPerson;
  post: typeof GUARD_POST;
  greeting: ReturnType<typeof guardGreeting>;
  /** Off its post (walking someone to the elevator): the escort moves and animates it meanwhile. */
  readonly away: boolean;
  leavePost(): void;
  /** Back at its post: standing there again, in the way as before. */
  backOnPost(): void;
  /** Turns to whoever is at (x, z) by the barrier with a hand up, at most once in a while. */
  warn(x: number, z: number, now: number): void;
  /** Whether (x, z) is up against the barrier, close enough to be warned. */
  atBarrier(x: number, z: number): boolean;
  /** Puts the barrier across the bottom step (you're a visitor), or takes it away. */
  setBarrier(on: boolean): void;
}

declare module '../../world/types' {
  interface OfficeHandles {
    stairGuard: StairGuard;
  }
}

export const stairGuard: Fixture<'stairGuard'> = () => {
  const group = new THREE.Group();
  const person = securityGuard();
  person.root.position.set(GUARD_POST.x, 0, GUARD_POST.z);
  person.root.rotation.y = GUARD_POST.rotY;
  group.add(person.root);
  const at: Collider = { ...GUARD_BOX, top: 99 };
  const colliders: Collider[] = [at];
  /** Round wherever the guard stands; nowhere while it's away, or for the boss (the office says who that is). */
  const block = () => {
    const p = person.root.position;
    Object.assign(at, away || guardPass.on ? PARKED : { minX: p.x - GUARD_HALF_DEPTH, maxX: p.x + GUARD_HALF_DEPTH, minZ: p.z - GUARD_HALF_WIDTH, maxZ: p.z + GUARD_HALF_WIDTH });
  };

  // The sign: a dark plaque on a post with a weighted foot, turned to face whoever walks up.
  const stand = new THREE.Group();
  stand.name = 'visitor-stop-sign';
  stand.position.set(SIGN.x, 0, SIGN.z);
  stand.rotation.y = -Math.PI / 2;
  const steel = toon('#5a5f6b');
  stand.add(mesh(new THREE.CylinderGeometry(0.17, 0.2, 0.05, 20), toon('#2b2d36'), 0, 0.025, 0));
  stand.add(mesh(new THREE.CylinderGeometry(0.022, 0.022, SIGN.height, 8), steel, 0, SIGN.height / 2, 0));
  const plaque = textPlane(tr('No visitors past here'), { bg: 'sign', size: 48 });
  plaque.scale.multiplyScalar(Math.min(0.72, 1.25 / plaque.geometry.parameters.width));
  const tall = (plaque.geometry.parameters.height * plaque.scale.y) / 2;
  plaque.position.set(0, SIGN.height + tall - 0.04, 0.03);
  // A board behind it, so it reads from the side and the back as the same sign.
  stand.add(mesh(roundedBox(plaque.geometry.parameters.width * plaque.scale.x * 0.96, tall * 1.9, 0.04, 0.03), toon('#3a2a20'), 0, plaque.position.y, 0));
  stand.add(plaque);
  group.add(stand);
  colliders.push({ ...SIGN_BOX, top: 99 });

  // A visitor goes no further than the foot of the stairs: a wall nobody else bumps into, put up for a
  // visitor only (and out of the way, far off, for everyone else).
  const barrier = BARRIER;
  const wall: Collider = { ...PARKED, top: 99 };
  colliders.push(wall);

  const greeting = guardGreeting(person);
  let away = false;
  let warnedAt = -Infinity;
  /** Turning to someone at the barrier, then back to the room. */
  let facing = GUARD_POST.rotY;
  let facingUntil = 0;
  const handle: StairGuard = {
    person,
    greeting,
    post: GUARD_POST,
    get away() {
      return away;
    },
    leavePost() {
      away = true;
      greeting.cancel();
      // Out of the way while it's gone: nobody bumps into where it stood.
      block();
    },
    backOnPost() {
      away = false;
      person.root.position.set(GUARD_POST.x, 0, GUARD_POST.z);
      block();
      person.root.rotation.set(0, GUARD_POST.rotY, 0);
      person.holdOn(false);
    },
    setBarrier(on) {
      Object.assign(wall, on ? barrier : PARKED);
    },
    atBarrier(x, z) {
      return Math.hypot(x - GUARD_POST.x, z - GUARD_POST.z) < 1.5 || x < barrier.maxX && x > barrier.minX - WARN_NEAR && z > barrier.minZ - 0.3 && z < barrier.maxZ;
    },
    warn(x, z, now) {
      if (away || greeting.active) return;
      facing = Math.atan2(x - person.root.position.x, z - person.root.position.z);
      facingUntil = now + 2500;
      if (now - warnedAt < 3000) return;
      warnedAt = now;
      person.reach();
    },
  };
  return {
    handle: { stairGuard: handle },
    group,
    colliders,
    update(t, dt) {
      if (away) return;
      const greeted = greeting.update(dt, t, performance.now());
      block();
      if (greeted) return;
      const want = performance.now() < facingUntil ? facing : GUARD_POST.rotY;
      const turn = Math.atan2(Math.sin(want - person.root.rotation.y), Math.cos(want - person.root.rotation.y));
      person.root.rotation.y += turn * Math.min(1, dt * 6);
      person.update(dt, t, false, false);
    },
  };
};
