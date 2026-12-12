import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { DICE_BOXES, DICE_CHAIRS, DICE_REACH, DICE_TABLE, ISLAND_RUG } from '../../../shared/dice';
import { model, paintModel, palette, type ModelName } from '../../world/models';
import { mergeByColor, mesh, toon } from '../../world/toon';
import type { Collider, Interactable } from '../../world/types';
import type { Fixture } from '../../world/office/fixture';
import { seatable } from '../../world/office/seats';

// The lobby's dice table (shared/dice.ts): Kenney's round table and four of its chairs in the office's wood, and a
// pair of dice on the table, drawn here: ivory, with dark pips, and red ones on the one and the four as dice have
// them in China. Built on every floor of the office and put up only where the floor's shape says the table
// stands (the lobby, see setTable).

/** How big a die is: big enough to read across the table, as cartoon dice are. */
export const DIE_SIZE = 0.13;

/** Each face's way out of the die, by the number on it: opposite faces add up to seven. */
export const FACE_OUT: Readonly<Record<number, THREE.Vector3>> = {
  1: new THREE.Vector3(0, 1, 0),
  6: new THREE.Vector3(0, -1, 0),
  2: new THREE.Vector3(1, 0, 0),
  5: new THREE.Vector3(-1, 0, 0),
  3: new THREE.Vector3(0, 0, 1),
  4: new THREE.Vector3(0, 0, -1),
};

/** Where each number's pips are on its face, in thirds of the face from its middle. */
const PIPS: Readonly<Record<number, [number, number][]>> = {
  1: [[0, 0]],
  2: [[-1, -1], [1, 1]],
  3: [[-1, -1], [0, 0], [1, 1]],
  4: [[-1, -1], [-1, 1], [1, -1], [1, 1]],
  5: [[-1, -1], [-1, 1], [0, 0], [1, -1], [1, 1]],
  6: [[-1, -1], [-1, 0], [-1, 1], [1, -1], [1, 0], [1, 1]],
};

const IVORY = '#fbf5e6';
const INK = '#2b2d42';
const RED = '#c8102e';
/** The office's wood, as the props by the west wall have it (world/office-props). */
const WOOD = { wood: '#c98b5a', _defaultMat: '#fff3dc' };

/** One die: a rounded ivory cube with its pips, in one mesh, its middle at its origin. */
function buildDie(): THREE.Object3D {
  const group = new THREE.Group();
  const body = new RoundedBoxGeometry(DIE_SIZE, DIE_SIZE, DIE_SIZE, 3, DIE_SIZE * 0.16);
  group.add(mesh(body, toon(IVORY)));
  const pip = new THREE.CircleGeometry(DIE_SIZE * 0.085, 14);
  const step = DIE_SIZE * 0.27;
  const z = new THREE.Vector3(0, 0, 1);
  for (const [face, out] of Object.entries(FACE_OUT)) {
    const n = Number(face);
    // Two directions across the face, square to the way it points.
    const u = Math.abs(out.y) > 0.5 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const w = new THREE.Vector3().crossVectors(out, u);
    const turn = new THREE.Quaternion().setFromUnitVectors(z, out);
    for (const [a, b] of PIPS[n]) {
      const dot = mesh(pip, toon(n === 1 || n === 4 ? RED : INK));
      dot.quaternion.copy(turn);
      dot.position.copy(out).multiplyScalar(DIE_SIZE / 2 + 0.0015).addScaledVector(u, a * step).addScaledVector(w, b * step);
      if (n === 1) dot.scale.setScalar(1.7);
      group.add(dot);
    }
  }
  const die = mergeByColor(group);
  body.dispose();
  pip.dispose();
  return die;
}

/** A Kenney model, standing on its own floor and centered across, scaled by `scale`, in the office's wood. Empty if it didn't load. */
function furniture(name: ModelName, scale: number): THREE.Object3D {
  const loaded = model(name);
  const root = new THREE.Group();
  if (!loaded) return root;
  const part = loaded.scene;
  const bounds = new THREE.Box3().setFromObject(part);
  const middle = bounds.getCenter(new THREE.Vector3());
  part.position.sub(new THREE.Vector3(middle.x, bounds.min.y, middle.z));
  root.add(part);
  root.scale.setScalar(scale);
  paintModel(root, palette(WOOD));
  return root;
}

/** How tall Kenney's tableRound is in its own units, so it comes out DICE_TABLE.height tall; its chairs take the same scale. */
const KENNEY_TABLE_HEIGHT = 0.367;

export interface DiceTableModel {
  group: THREE.Group;
  /** The two dice, each moved and turned by itself as it tumbles (see tumble.ts). */
  dice: [THREE.Object3D, THREE.Object3D];
  /** Where the throw floats, over the middle of the table. */
  readonly above: THREE.Vector3;
  /** Walk up to the table and press E. */
  interactable: Interactable;
  /** Whether it stands on the floor you're on. */
  shown: boolean;
}

declare module '../../world/types' {
  interface OfficeHandles {
    /** The lobby's dice table, its chairs and its dice (features/dice). */
    diceTable: DiceTableModel;
  }
}

/** Out where nobody walks: what's in the way of the table on a floor without it. */
const AWAY = { minX: 1e6, maxX: 1e6, minZ: 1e6, maxZ: 1e6 };

/**
 * The dice table in the middle of the lobby: up where the floor's shape has it (shared/dice.ts diceTable), and
 * on every other floor hidden, out of the way, with nothing there to sit on or throw.
 */
export const diceTable: Fixture<'diceTable'> = (site) => {
  const group = new THREE.Group();
  group.name = 'dice-table';
  // The play island's round rug under the table and its chairs, put up and away with them, flat on the floor with
  // nothing to bump into: honey, with a darker edge. It lies lower than a long table's rug (2 cm), which the visitor
  // office's lobby has along its north edge.
  const { x: rx, z: rz, radius } = ISLAND_RUG;
  group.add(mesh(new THREE.CylinderGeometry(radius, radius, 0.008, 96), toon('#e0a458'), rx, 0.004, rz, false));
  group.add(mesh(new THREE.CylinderGeometry(radius - 0.18, radius - 0.18, 0.008, 96), toon('#f1c27d'), rx, 0.008, rz, false));
  const scale = DICE_TABLE.height / KENNEY_TABLE_HEIGHT;
  // One mesh for the table: merged in its own units, then scaled and put in place.
  const table = mergeByColor(furniture('dice-table', 1));
  table.scale.setScalar(scale);
  table.position.set(DICE_TABLE.x, 0, DICE_TABLE.z);
  group.add(table);
  const chairs = DICE_CHAIRS.map((c) => {
    const chair = furniture('dice-chair', scale);
    chair.position.set(c.x, 0, c.z);
    chair.rotation.y = c.rotY;
    group.add(chair);
    return chair;
  });
  const dice: [THREE.Object3D, THREE.Object3D] = [buildDie(), buildDie()];
  for (const die of dice) group.add(die);

  const interactable: Interactable = { kind: 'dice', x: DICE_TABLE.x, z: DICE_TABLE.z, radius: DICE_REACH };
  group.userData.interact = interactable;
  const seats: Interactable[] = [];
  // Close in: between two chairs the table is what E is about, so you throw from your feet there.
  chairs.forEach((chair, i) => seatable(chair, DICE_CHAIRS[i].id, 0.8, seats));
  const colliders: Collider[] = DICE_BOXES.map(({ minX, maxX, minZ, maxZ, top }) => ({ minX, maxX, minZ, maxZ, top }));
  const placed = colliders.map((c) => ({ ...c }));

  const built: DiceTableModel = { group, dice, above: new THREE.Vector3(DICE_TABLE.x, 2.3, DICE_TABLE.z), interactable, shown: true };
  return {
    group,
    colliders,
    interactables: [interactable, ...seats],
    handle: { diceTable: built },
    setTable(shape) {
      const on = !!shape?.dice;
      built.shown = on;
      group.visible = on;
      for (const it of [interactable, ...seats]) it.off = !on;
      colliders.forEach((c, i) => Object.assign(c, on ? placed[i] : AWAY));
    },
  };
};
