/**
 * Three dog cages down in the castle's dungeon (shared/castle.ts), in a row along its west wall north of
 * the torch: a big one for 大脚 the golden retriever, and a small one each for 菠萝 the black shiba and the
 * floor's own dog (不理, or whatever it's been named in ⚙️ Settings). Wire cages with a door, a cushion
 * and a bowl in each, and a name plate on the front. They stand empty: the dogs go about the floors as
 * ever. An office without the dog pack has only the floor dog's cage, so the other two names never show.
 */
import * as THREE from 'three';
import { castlePlan } from '../../../shared/castle';
import { DOG_NAME } from '../../../shared/dog';
import type { Ctx } from '../../core/context';
import { features } from '../../core/features';
import { store } from '../../state';
import type { Collider } from '../../world/types';
import type { World } from '../../world/world';
import { mergeByMaterial, mesh, roundedBox, textPlane, toon } from '../../world/toon';
import { kennelPlan, type Cage } from './kennel-plan';
/** Wire every this many meters, and how thick. */
const MESH = 0.09;
const WIRE = 0.012;
const BAR = 0.035;

const STEEL = toon('#7d848e');
const STEEL_DARK = toon('#4c525b');
const TRAY = toon('#3b3f46');
const BOWL = toon('#b9c0c9');
const KIBBLE = toon('#8a5a2e');
const BRASS = toon('#9c7a3c');
const PLAQUE = toon('#6b4526');
// Thin wires drawn with the toon outline would be a thick black smudge.
for (const m of [STEEL]) m.userData.outlineParameters = { visible: false };

/** Wires across a w by h rectangle in the plane through `at`, along `u` and `v`: one length of box per wire. */
function grid(into: THREE.Object3D, mat: THREE.Material, at: THREE.Vector3, u: THREE.Vector3, v: THREE.Vector3, w: number, h: number, skip?: (a: number, b: number) => boolean) {
  const along = (len: number, dir: THREE.Vector3) => {
    const g = new THREE.BoxGeometry(WIRE, WIRE, len);
    const m = new THREE.Mesh(g, mat);
    m.lookAt(dir);
    return m;
  };
  for (let a = MESH; a < w - MESH / 2; a += MESH) {
    if (skip?.(a, h / 2)) continue;
    const m = along(h, v);
    m.position.copy(at).addScaledVector(u, a).addScaledVector(v, h / 2);
    into.add(m);
  }
  for (let b = MESH; b < h - MESH / 2; b += MESH) {
    if (skip?.(w / 2, b)) continue;
    const m = along(w, u);
    m.position.copy(at).addScaledVector(u, w / 2).addScaledVector(v, b);
    into.add(m);
  }
}

/**
 * One cage in its own frame: its back against the wall at z = -d/2, its door in the front at z = +d/2, its
 * floor at y = 0. What never changes is merged into a few meshes; the name plate is returned to repaint.
 */
function buildCage(c: Cage): { group: THREE.Group; plate: THREE.Group } {
  const { w, d, h } = c.size;
  const parts = new THREE.Group();
  const X = new THREE.Vector3(1, 0, 0);
  const Y = new THREE.Vector3(0, 1, 0);
  const Z = new THREE.Vector3(0, 0, 1);
  const base = 0.06;
  // The frame: an iron bar along each edge, on little feet, and a tray for a floor.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.add(mesh(new THREE.BoxGeometry(BAR, h, BAR), STEEL_DARK, (sx * w) / 2, h / 2, (sz * d) / 2));
  for (const y of [base, h]) {
    for (const sz of [-1, 1]) parts.add(mesh(new THREE.BoxGeometry(w + BAR, BAR, BAR), STEEL_DARK, 0, y, (sz * d) / 2));
    for (const sx of [-1, 1]) parts.add(mesh(new THREE.BoxGeometry(BAR, BAR, d + BAR), STEEL_DARK, (sx * w) / 2, y, 0));
  }
  parts.add(mesh(new THREE.BoxGeometry(w, 0.04, d), TRAY, 0, base - 0.01, 0));
  // Wire on every side and over the top; the front has the door in it.
  const door = { w: Math.min(0.62, w - 0.22), h: h - 0.36 };
  const inDoor = (a: number, b: number) => Math.abs(a - w / 2) < door.w / 2 + 0.02 && b > base && b < base + door.h + 0.02;
  grid(parts, STEEL, new THREE.Vector3(-w / 2, base, -d / 2), X, Y, w, h - base);
  grid(parts, STEEL, new THREE.Vector3(-w / 2, base, d / 2), X, Y, w, h - base, inDoor);
  for (const sx of [-1, 1]) grid(parts, STEEL, new THREE.Vector3((sx * w) / 2, base, -d / 2), Z, Y, d, h - base);
  grid(parts, STEEL, new THREE.Vector3(-w / 2, h, -d / 2), X, Z, w, d);
  // The door: a frame of bar round its own wire, hinged on the left, a latch bolted shut on the right.
  const dz = d / 2 + 0.03;
  const [dl, dr, db, dt] = [-door.w / 2, door.w / 2, base + 0.04, base + 0.04 + door.h];
  parts.add(mesh(new THREE.BoxGeometry(door.w, BAR, BAR), STEEL_DARK, 0, db, dz));
  parts.add(mesh(new THREE.BoxGeometry(door.w, BAR, BAR), STEEL_DARK, 0, dt, dz));
  parts.add(mesh(new THREE.BoxGeometry(BAR, door.h, BAR), STEEL_DARK, dl, (db + dt) / 2, dz));
  parts.add(mesh(new THREE.BoxGeometry(BAR, door.h, BAR), STEEL_DARK, dr, (db + dt) / 2, dz));
  grid(parts, STEEL, new THREE.Vector3(dl, db, dz), X, Y, door.w, door.h);
  for (const y of [db + 0.15, dt - 0.15]) parts.add(mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.08, 8), BRASS, dl - 0.03, y, dz));
  parts.add(mesh(new THREE.BoxGeometry(0.16, 0.035, 0.035), BRASS, dr - 0.02, (db + dt) / 2, dz + 0.03));
  parts.add(mesh(new THREE.BoxGeometry(0.035, 0.08, 0.04), BRASS, dr + 0.06, (db + dt) / 2, dz + 0.03));
  // A cushion at the back, and a bowl of kibble by the door.
  const cushion = mesh(roundedBox(w - 0.14, 0.09, d * 0.62, 0.04), toon(c.cushion), 0, base + 0.06, -d / 2 + 0.07 + (d * 0.62) / 2);
  parts.add(cushion);
  const bowl = new THREE.LatheGeometry(
    [
      [0.001, 0],
      [0.11, 0],
      [0.14, 0.07],
      [0.13, 0.075],
      [0.1, 0.02],
      [0.001, 0.02],
    ].map(([r, y]) => new THREE.Vector2(r, y)),
    14,
  );
  const bx = w / 2 - 0.2;
  const bz = d / 2 - 0.2;
  parts.add(mesh(bowl, BOWL, bx, base + 0.01, bz, false));
  parts.add(mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.03, 10), KIBBLE, bx, base + 0.045, bz, false));

  const group = new THREE.Group();
  group.add(mergeByMaterial(parts));
  // The name plate, wired to the front just under the top, over the door.
  const plate = new THREE.Group();
  plate.position.set(0, h - 0.1, d / 2 + 0.04);
  group.add(plate);
  return { group, plate };
}

/** Paints `name` on a plate: a little wooden board with the name on a card nailed to it. */
function paintPlate(plate: THREE.Group, name: string, width: number) {
  for (const o of [...plate.children]) {
    o.removeFromParent();
    const m = o as THREE.Mesh;
    if (m.userData.text !== undefined) {
      (m.material as THREE.MeshBasicMaterial).map?.dispose();
      (m.material as THREE.Material).dispose();
    }
    m.geometry?.dispose();
  }
  const card = textPlane(name, { bg: '#efe3c2', color: '#4a2c17', size: 60, border: '#6b4526', emoji: 'keep' });
  const span = card.geometry.parameters.width;
  card.scale.setScalar(Math.min(width / span, 0.95));
  card.position.z = 0.016;
  const board = mesh(new THREE.BoxGeometry(Math.min(width, span * card.scale.x) + 0.08, card.geometry.parameters.height * card.scale.y + 0.06, 0.025), PLAQUE, 0, 0, 0, false);
  plate.add(board, card);
}

export function castleKennels(ctx: Ctx) {
  const plan = castlePlan();
  const d = plan.dungeon;
  if (!d) return;
  const group = new THREE.Group();
  group.visible = false;
  ctx.scene.add(group);

  const pack = features.dogPack;
  const cages = kennelPlan(d, pack);
  const colliders: Collider[] = [];
  const plates = new Map<Cage['who'], { plate: THREE.Group; width: number }>();
  for (const c of cages) {
    const { w } = c.size;
    const built = buildCage(c);
    // Its back to the wall, its door facing east into the vault.
    built.group.position.set(c.x, d.floor, c.z);
    built.group.rotation.y = Math.PI / 2;
    group.add(built.group);
    plates.set(c.who, { plate: built.plate, width: Math.min(0.4, w - 0.4) });
    colliders.push(c.collider);
  }

  let named = '';
  const name = () => {
    const floorDog = store.dog?.name?.trim() || DOG_NAME;
    if (floorDog === named) return;
    named = floorDog;
    for (const [who, p] of plates) paintPlate(p.plate, who === 'dajiao' ? '大脚' : who === 'boluo' ? '菠萝' : floorDog, p.width);
  };
  name();
  store.on('dog', name);

  // In the way, in the castle's world (and again if it's built anew).
  const blocked = new WeakSet<World>();
  const inCastle = () => store.inCastle && !!ctx.world().dungeon;

  // Only worth drawing from down there, or looking down the stairs (as the dungeon's own things are).
  const [o0, o1, p0, p1] = d.opening;
  ctx.ticks.add('world', () => {
    const world = ctx.world();
    if (inCastle() && !blocked.has(world)) {
      blocked.add(world);
      world.dungeon!.addFurniture(colliders);
    }
    const eye = ctx.camera.position;
    group.visible = inCastle() && (eye.y < d.ceiling - 0.1 || (eye.x > o0 - 7 && eye.x < o1 + 7 && eye.z > p0 - 7 && eye.z < p1 + 7));
  });
}
