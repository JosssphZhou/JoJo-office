import * as THREE from 'three';
import { WALL_HEIGHT, deskSeat, type DeskDef } from '../../../shared/layout';
import { TABLE, TABLE_SEATS, seatsOf, tableBoxes, type TableLayout } from '../../../shared/long-table';
import { mergeByMaterial, mesh, roundedBox, toon } from '../toon';
import type { Collider, DeskView, Interactable } from '../types';
import type { Fixture } from './fixture';
import { PALETTE, box } from './materials';
import { deskBooks, deskMug, pendant, plant } from './props';
import { headChair } from './head-furniture';
import { chair, vacancyMarker } from './seats';

// A project floor's long table (see shared/long-table.ts): one top as long as the team, trestle legs, a
// panel down the middle between the two rows of laptops, a rug and a row of lamps over it. The seats are
// there for as many people as the layout says, each with its chair and its laptop's place; the
// desks the floor has for its own workers are put away while this stands (see Office.setTable).

/** One seat at the table: its chair, the places its laptop and its worker go, and a knick-knack on the table. */
export function buildTableSeat(def: DeskDef, index: number): DeskView {
  const group = new THREE.Group();
  group.position.set(def.x, 0, def.z);
  group.rotation.y = def.rotY;
  const h = TABLE.height;
  // Out of the way of the laptop, toward the middle of the table: the mug in the chair's color, a succulent or some books.
  const deco = def.table?.head ? -1 : index % 3;
  if (deco === 0) {
    const mug = deskMug(PALETTE.chairs[index % PALETTE.chairs.length]);
    mug.position.set(TABLE.pitch / 2 - 0.22, h, -0.2);
    group.add(mug);
  } else if (deco === 1) {
    const p = plant('succulent');
    p.position.set(-TABLE.pitch / 2 + 0.22, h, -0.22);
    group.add(p);
  } else if (deco === 2) {
    const books = deskBooks(Math.floor(index / 3));
    books.position.set(TABLE.pitch / 2 - 0.24, h, -0.26);
    group.add(books);
  }

  const laptopAnchor = new THREE.Object3D();
  laptopAnchor.position.set(0, h, -0.06);
  laptopAnchor.scale.setScalar(1.3);
  group.add(laptopAnchor);

  // On the chair, facing the table.
  const seatAnchor = new THREE.Object3D();
  seatAnchor.position.set(0, 0.4, 0.93);
  seatAnchor.rotation.y = Math.PI;
  seatAnchor.scale.setScalar(0.82);
  group.add(seatAnchor);

  // Up on the table beside the laptop, where the worker dances when a pull request merges.
  const stage = new THREE.Object3D();
  stage.position.set(0.5, h - 0.07, 0.18);
  group.add(stage);

  const ch = def.table?.head ? headChair() : chair(PALETTE.chairs[index % PALETTE.chairs.length]);
  ch.position.set(0, 0, 0.9);
  group.add(ch);

  // No empty chairs at this table, so nothing to show a free one with.
  const vacancy = vacancyMarker(h + 0.55);
  vacancy.visible = false;
  group.add(vacancy);
  return { def, group, laptopAnchor, seatAnchor, stage, chair: ch, vacancy, vacancyY: h + 0.55 };
}

/** The table's top, legs and middle panel, and the rug and the lamps over it, for one table of `layout` (the `n`th, from 1). */
function buildTable(layout: TableLayout, n: number, trim: THREE.Material): { group: THREE.Group; collider: Collider } {
  const t = tableBoxes(layout)[n - 1];
  const length = t.maxX - t.minX;
  const mid = (t.minX + t.maxX) / 2;
  const h = TABLE.height;
  const group = new THREE.Group();
  const parts = new THREE.Group();
  parts.add(mesh(roundedBox(length - 0.04, 0.08, TABLE.width - 0.04, 0.08), toon(PALETTE.desk), mid, h - 0.04, t.axis));
  // A trestle at each end and one about every three meters between.
  const legMat = toon('#8d99ae');
  const trestles = Math.max(2, Math.round(length / 3.2) + 1);
  for (let i = 0; i < trestles; i++) {
    const x = t.minX + 0.25 + ((length - 0.5) * i) / (trestles - 1);
    parts.add(mesh(box(0.07, h - 0.08, TABLE.width - 0.5), legMat, x, (h - 0.08) / 2, t.axis));
  }
  // The panel under the top, down the middle: the people across can't see each other's knees.
  parts.add(mesh(box(length - 0.3, 0.32, 0.03), trim, mid, h - 0.26, t.axis));
  group.add(mergeByMaterial(parts));
  // Wide enough for the chairs on both sides, and short of the next table's.
  group.add(mesh(roundedBox(length + 2.6, 0.02, 4.4, 0.6), toon(PALETTE.rugs[(n - 1) % PALETTE.rugs.length]), mid, 0.011, t.axis, false));
  const lamps = Math.max(1, Math.round(length / 3.4));
  for (let i = 0; i < lamps; i++) {
    const lamp = pendant(WALL_HEIGHT - 4.05);
    lamp.position.set(t.minX + (length * (i + 0.5)) / lamps, 4.05, t.axis);
    group.add(lamp);
  }
  return { group, collider: { minX: t.minX + 0.02, maxX: t.maxX - 0.02, minZ: t.minZ + 0.02, maxZ: t.maxZ - 0.02, top: h } };
}

/** The long table: built (and its seats with it) for the layout the floor's plan gives, taken down when it says none or seats nobody (the lobby). */
export const longTable: Fixture = (site) => {
  const seats = new Map<string, { view: DeskView; it: Interactable }>();
  let key = '';
  let built: { group: THREE.Group; collider: Collider }[] = [];

  const clear = () => {
    for (const b of built) {
      b.group.removeFromParent();
      b.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
      const i = site.colliders.indexOf(b.collider);
      if (i >= 0) site.colliders.splice(i, 1);
    }
    built = [];
  };

  const setTable = (layout: TableLayout | undefined) => {
    const wanted = new Set(layout ? seatsOf(layout) : []);
    const sideIndex = new Map(TABLE_SEATS.filter((d) => !d.table?.head).map((d, i) => [d.id, i + 1]));
    TABLE_SEATS.forEach((def) => {
      let seat = seats.get(def.id);
      if (!seat && wanted.has(def.id)) {
        // Built the first time somebody sits there, so a floor of a few people costs a few chairs.
        const view = buildTableSeat(def, sideIndex.get(def.id) ?? 0);
        site.group.add(view.group);
        site.desks.set(def.id, view);
        const at = deskSeat(def, 1.25);
        const it: Interactable = { kind: 'desk', deskId: def.id, x: at.x, z: at.z, radius: 1.3, off: true };
        site.interactables.push(it);
        view.group.userData.interact = it;
        seats.set(def.id, (seat = { view, it }));
      }
      if (!seat) return;
      seat.view.group.visible = wanted.has(def.id);
      seat.it.off = !wanted.has(def.id);
    });
    const next = layout ? `${layout.sides}:${layout.head}` : '';
    if (next === key) return;
    key = next;
    clear();
    if (!layout) return;
    built = tableBoxes(layout).map((_, i) => buildTable(layout, i + 1, site.looks.trim));
    for (const b of built) {
      site.group.add(b.group);
      site.colliders.push(b.collider);
    }
  };
  return { setTable };
};
