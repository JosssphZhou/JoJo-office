import * as THREE from 'three';
import { COIN_JAR, GACHA_BOXES, GACHA_MACHINE, GACHA_PRICE, frontOf } from '../../../shared/gacha';
import type { Fixture } from '../../world/office/fixture';
import { mesh } from '../../world/toon';
import type { Collider, Interactable } from '../../world/types';
import { buildJar, coinGeometry, coinMaterial, type Jar } from './jar';
import { TURN, buildMachine, type Machine } from './machine';

// The real office lobby's coin jar and capsule machine (shared/gacha.ts says where). Built on every floor of the
// office and put up only where the floor's shape says they stand (gachaTable: the lobby), as the dice table is. A
// draw's coins fly from the jar's mouth into the machine's slot; the rest of each is its own (jar.ts, machine.ts).

/** Out where nobody walks: what's in the way of them on a floor without them. */
const AWAY = { minX: 1e6, maxX: 1e6, minZ: 1e6, maxZ: 1e6 };
/** The most coins seen flying into the slot for one draw, and how long after one another they leave the jar (s). */
const FLYING = 6;
const FLY_GAP = 0.04;
/** How high the stand and the machine come up (m), for what you bump into. */
const TOPS = { 'capsule machine': GACHA_MACHINE.domeY + GACHA_MACHINE.domeR, 'coin jar': COIN_JAR.base + 0.6 } as Record<string, number>;

export interface GachaCorner {
  group: THREE.Group;
  jar: Jar;
  machine: Machine;
  /** E at the machine; the jar's hint. Off where they don't stand. */
  machineSpot: Interactable;
  jarSpot: Interactable;
  /** Whether they stand on the floor you're on. */
  shown: boolean;
  /** A draw: the coins fly from the jar into the slot, and the machine turns (machine.ts TURN). */
  draw(rarity: Parameters<Machine['turn']>[0]): void;
}

declare module '../../world/types' {
  interface OfficeHandles {
    /** The lobby's coin jar and capsule machine (features/gacha). */
    gacha: GachaCorner;
  }
}

export const gachaCorner: Fixture<'gacha'> = () => {
  const group = new THREE.Group();
  group.name = 'gacha';
  const coin = coinGeometry();
  const jar = buildJar(coin);
  jar.group.position.set(COIN_JAR.x, 0, COIN_JAR.z);
  jar.group.rotation.y = COIN_JAR.rotY;
  const machine = buildMachine();
  machine.group.position.set(GACHA_MACHINE.x, 0, GACHA_MACHINE.z);
  machine.group.rotation.y = GACHA_MACHINE.rotY;
  group.add(jar.group, machine.group);

  // The coins of a draw on their way from the jar's mouth to the slot, a little stream of them, each a moment after the one before.
  const flying = Array.from({ length: Math.min(GACHA_PRICE, FLYING) }, () => {
    const m = mesh(coin, coinMaterial(), 0, 0, 0, false);
    m.visible = false;
    group.add(m);
    return m;
  });
  let flight = Infinity;
  let from = new THREE.Vector3();
  let to = new THREE.Vector3();

  // E at the machine from in front of it; the jar has a hint and nothing to press (see index.ts).
  const [mx, mz] = frontOf(GACHA_MACHINE);
  const [jx, jz] = frontOf(COIN_JAR);
  const machineSpot: Interactable = { kind: 'gacha', x: mx, z: mz, radius: 1.3 };
  const jarSpot: Interactable = { kind: 'coinjar', x: jx, z: jz, radius: 0.95 };
  machine.group.userData.interact = machineSpot;
  jar.group.userData.interact = jarSpot;
  const colliders: Collider[] = GACHA_BOXES.map(({ name, minX, maxX, minZ, maxZ }) => ({ minX, maxX, minZ, maxZ, top: TOPS[name] }));
  const placed = colliders.map((c) => ({ ...c }));

  const corner: GachaCorner = {
    group,
    jar,
    machine,
    machineSpot,
    jarSpot,
    shown: true,
    draw(rarity) {
      machine.turn(rarity);
      flight = 0;
      from = group.worldToLocal(jar.mouth());
      to = group.worldToLocal(machine.slot());
    },
  };
  return {
    group,
    colliders,
    interactables: [machineSpot, jarSpot],
    handle: { gacha: corner },
    setTable(shape) {
      const on = !!shape?.gacha;
      corner.shown = on;
      group.visible = on;
      machineSpot.off = jarSpot.off = !on;
      colliders.forEach((c, i) => Object.assign(c, on ? placed[i] : AWAY));
    },
    update(_t, dt) {
      if (!corner.shown) return;
      jar.update(dt);
      machine.update(dt);
      flight += dt;
      flying.forEach((m, i) => {
        // All of them in the slot by TURN.coins.
        const k = (flight - i * FLY_GAP) / (TURN.coins - (flying.length - 1) * FLY_GAP);
        m.visible = k >= 0 && k < 1;
        if (!m.visible) return;
        // Up out of the mouth and over in an arc, dropping into the slot edge first.
        m.position.lerpVectors(from, to, k).setY(from.y + (to.y - from.y) * k + Math.sin(Math.PI * k) * 0.35);
        m.rotation.set(Math.PI / 2 * k, 0, k * 8);
      });
    },
  };
};
