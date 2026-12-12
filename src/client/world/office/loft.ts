import { STAIR_DETAIL } from '../../../shared/boss-loft';
import { tr } from '../../i18n';
import * as THREE from 'three';
import { LOFT, STAIRS, WALL_T } from '../../../shared/layout';
import { mesh, roundedBox, textPlane, toon } from '../toon';
import type { Collider, Interactable } from '../types';
import type { Fixture } from './fixture';
import { PALETTE, box, floorTexture, glassPane, type Looks } from './materials';
import { coffeeTable, floorPlant, loungeCouch, pendant, plant } from './props';
import { BOSS_DESK, BOSS_LOUNGE, LOFT_SUPPORTS } from '../../../shared/boss-loft';
import { fitted } from '../../features/bossoffice/kenney';
import { chair, seatable } from './seats';

/**
 * The upstairs office: a loft on posts in the south-east corner, with glass on the two sides that
 * face the desks, reached by stairs along the south wall.
 */
export function buildLoft(parent: THREE.Group, colliders: Collider[], interactables: Interactable[], looks: Looks): THREE.Mesh {
  const group = new THREE.Group();
  group.name = 'boss-office-loft';
  // Cut the mezzanine away at its fixture, without changing the overview camera module.
  group.visible = !new URLSearchParams(globalThis.location?.search ?? '').has('overview');
  parent.add(group);
  const { minX, maxX, minZ, maxZ, y: floorY, height } = LOFT;
  const w = maxX - minX;
  const d = maxZ - minZ;
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  const roofY = floorY + height;
  const SLAB = 0.25;
  const T = 0.12; // glass wall thickness
  const wallMat = looks.wall;
  const trimMat = looks.trim;
  const frameMat = toon('#ffffff');
  const woodMat = toon(PALETTE.wood);

  // Floor slab, planked like downstairs, with a trim fascia you see from below.
  group.add(mesh(box(w, SLAB, d), trimMat, cx, floorY - SLAB / 2, cz));
  const planks = floorTexture(w, d);
  looks.planks.push(planks);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshToonMaterial({ map: planks, gradientMap: (toon('#fff') as THREE.MeshToonMaterial).gradientMap }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(cx, floorY + 0.005, cz);
  floor.receiveShadow = true;
  group.add(floor);
  colliders.push({ minX, maxX, minZ, maxZ, bottom: floorY - SLAB, top: floorY });

  // Posts holding up the open corner.
  for (const x of LOFT_SUPPORTS.xs) {
    group.add(mesh(new THREE.CylinderGeometry(0.12, 0.12, floorY - SLAB, 12), trimMat, x, (floorY - SLAB) / 2, LOFT_SUPPORTS.z));
    colliders.push({ minX: x - 0.14, maxX: x + 0.14, minZ: LOFT_SUPPORTS.z - LOFT_SUPPORTS.radius, maxZ: LOFT_SUPPORTS.z + LOFT_SUPPORTS.radius, top: floorY - SLAB });
  }

  // The outside walls carry on up behind the loft (buildWalls); the sun shines through them and the roof.
  // The roof runs into them, stopping short of their outside face.
  const into = WALL_T - 0.03;
  const roof = mesh(box(w + into, 0.2, d + into), wallMat, cx + into / 2, roofY + 0.1, cz + into / 2, false);
  group.add(roof);
  group.add(mesh(box(w + 0.02 + into, 0.24, 0.04), trimMat, cx + (into - 0.02) / 2, roofY + 0.1, minZ - 0.02, false));
  group.add(mesh(box(0.04, 0.24, d + 0.02 + into), trimMat, minX - 0.02, roofY + 0.1, cz + (into - 0.02) / 2, false));
  colliders.push({ minX, maxX, minZ, maxZ, bottom: roofY, top: roofY + 0.2 });
  group.add(mesh(box(w, 0.25, 0.04), trimMat, cx, floorY + 0.125, maxZ - 0.02, false));
  group.add(mesh(box(0.04, 0.25, d), trimMat, maxX - 0.02, floorY + 0.125, cz, false));

  // Floor-to-ceiling glass on the north and west sides, so you can look down on everyone working.
  const doorZ = STAIRS.minZ;
  const pane = (len: number, px: number, pz: number, rotY: number) => {
    const g = glassPane(len, height);
    g.position.set(px, floorY + height / 2, pz);
    g.rotation.y = rotY;
    group.add(g);
  };
  const bar = (bw: number, bh: number, bd: number, x: number, y: number, z: number) => group.add(mesh(box(bw, bh, bd), frameMat, x, y, z, false));
  const northZ = minZ + T / 2;
  const westX = minX + T / 2;
  for (let i = 0; i < 6; i++) pane(w / 6, minX + (i + 0.5) * (w / 6), northZ, 0);
  for (let i = 0; i <= 6; i++) bar(0.1, height, T + 0.04, minX + i * (w / 6), floorY + height / 2, northZ);
  bar(w, 0.12, T + 0.06, cx, floorY + 0.06, northZ);
  bar(w, 0.12, T + 0.06, cx, roofY - 0.06, northZ);
  const westLen = doorZ - minZ;
  for (let i = 0; i < 2; i++) pane(westLen / 2, westX, minZ + (i + 0.5) * (westLen / 2), Math.PI / 2);
  for (let i = 0; i <= 2; i++) bar(T + 0.04, height, 0.1, westX, floorY + height / 2, minZ + i * (westLen / 2));
  bar(T + 0.06, 0.12, westLen, westX, floorY + 0.06, minZ + westLen / 2);
  bar(T + 0.06, 0.12, westLen, westX, roofY - 0.06, minZ + westLen / 2);
  colliders.push({ minX, maxX, minZ, maxZ: minZ + T, bottom: floorY, top: 99 });
  colliders.push({ minX, maxX: minX + T, minZ, maxZ: doorZ, bottom: floorY, top: 99 });
  // Over the door at the top of the stairs.
  const doorTop = floorY + 3.2;
  group.add(mesh(box(T + 0.04, roofY - doorTop, maxZ - doorZ), wallMat, westX, (roofY + doorTop) / 2, (doorZ + maxZ) / 2, false));
  colliders.push({ minX, maxX: minX + T, minZ: doorZ, maxZ, bottom: doorTop, top: roofY });

  // Stairs: a solid run of steps up the south wall, wood treads, a handrail on the open side.
  const { fromX, toX, steps } = STAIRS;
  const sw = STAIRS.maxZ - STAIRS.minZ;
  const run = (toX - fromX) / steps;
  const rise = floorY / steps;
  const profile = new THREE.Shape();
  profile.moveTo(0, 0);
  for (let i = 0; i < steps; i++) {
    profile.lineTo(i * run, (i + 1) * rise - 0.04);
    profile.lineTo((i + 1) * run, (i + 1) * rise - 0.04);
  }
  profile.lineTo(toX - fromX, 0);
  profile.closePath();
  const stairs = mesh(new THREE.ExtrudeGeometry(profile, { depth: sw, bevelEnabled: false }), wallMat, fromX, 0, STAIRS.minZ);
  group.add(stairs);
  for (let i = 1; i <= steps; i++) {
    group.add(mesh(box(run + STAIR_DETAIL.treadNose, 0.06, sw), woodMat, fromX + (i - 0.5) * run - STAIR_DETAIL.treadNose / 2, i * rise - 0.03, STAIRS.minZ + sw / 2, false));
    colliders.push({ minX: fromX + (i - 1) * run, maxX: fromX + i * run, minZ: STAIRS.minZ, maxZ: STAIRS.maxZ, top: i * rise });
  }
  const railZ = STAIRS.minZ + STAIR_DETAIL.railInset;
  const railH = 0.9;
  const inkMat = toon(PALETTE.deskLeg);
  for (let i = 1; i <= steps; i += 2) {
    group.add(mesh(new THREE.CylinderGeometry(0.03, 0.03, railH, 6), inkMat, fromX + (i - 0.5) * run, i * rise + railH / 2, railZ, false));
  }
  const x0 = fromX + 0.5 * run;
  const x1 = fromX + (steps - 0.5) * run;
  const handrail = mesh(box(Math.hypot(x1 - x0, (x1 - x0) * (rise / run)) + 0.1, STAIR_DETAIL.railWidth, STAIR_DETAIL.railWidth), woodMat, (x0 + x1) / 2, (rise + floorY) / 2 + railH, railZ, false);
  handrail.rotation.z = Math.atan2(rise, run);
  group.add(handrail);
  // You can't step off the side of the stairs, or climb on from it.
  colliders.push({ minX: fromX, maxX: toX, minZ: STAIRS.minZ - 0.1, maxZ: STAIRS.minZ, top: 99 });

  // Inside: the big desk facing the glass, a comfy couch, a telescope aimed at the desks.
  const deskX = BOSS_DESK.x;
  const deskZ = BOSS_DESK.z;
  const desk = new THREE.Group();
  desk.add(mesh(roundedBox(BOSS_DESK.width, 0.1, BOSS_DESK.depth, 0.1), woodMat, 0, 0.78, 0));
  desk.add(mesh(box(3, 0.66, 0.08), toon('#8a5a3b'), 0, 0.4, -0.7));
  for (const sx of [-1, 1]) desk.add(mesh(box(0.1, 0.72, 1.4), toon('#8a5a3b'), sx * 1.45, 0.37, 0));
  desk.add(mesh(roundedBox(0.9, 0.55, 0.06, 0.03), toon(PALETTE.ink), 0, 1.18, -0.2));
  desk.add(mesh(box(0.08, 0.2, 0.08), toon(PALETTE.ink), 0, 0.93, -0.2));
  // Minesweeper plays on it (features/arcade/ui.ts).
  const screen = mesh(new THREE.PlaneGeometry(0.8, 0.45), new THREE.MeshBasicMaterial({ color: '#4cc9f0' }), 0, 1.18, -0.165, false);
  desk.add(screen);
  desk.add(mesh(new THREE.CylinderGeometry(0.06, 0.05, 0.12, 10), toon('#ffd166'), 0.9, 0.89, 0.15));
  const plate = textPlane(tr("👑 BOSS"), { bg: '#ffd166', size: 48 });
  plate.scale.multiplyScalar(0.55);
  plate.position.set(0, 0.5, -0.55);
  plate.rotation.y = Math.PI;
  desk.add(plate);
  const bossChair = chair('#2b2d42');
  bossChair.scale.setScalar(1.2);
  bossChair.position.set(0, 0, 1.45);
  desk.add(bossChair);
  seatable(bossChair, 'boss-chair', 1.2, interactables);
  // Clicking the screen is using the computer (features/bossoffice/world.ts sets that; it needs this screen).
  desk.name = 'boss-office-desk';
  desk.rotation.y = BOSS_DESK.rotY;
  desk.position.set(deskX, floorY, deskZ);
  group.add(desk);
  const dx = Math.abs(Math.cos(BOSS_DESK.rotY)) * BOSS_DESK.width / 2 + Math.abs(Math.sin(BOSS_DESK.rotY)) * BOSS_DESK.depth / 2;
  const dz = Math.abs(Math.sin(BOSS_DESK.rotY)) * BOSS_DESK.width / 2 + Math.abs(Math.cos(BOSS_DESK.rotY)) * BOSS_DESK.depth / 2;
  colliders.push({ minX: deskX - dx, maxX: deskX + dx, minZ: deskZ - dz, maxZ: deskZ + dz, bottom: floorY, top: floorY + 0.83 });

  // Existing Blender lounge models and Kenney shelves, with a broad aisle between work and guests.
  const couch = loungeCouch();
  couch.name = 'boss-office-sofa';
  couch.scale.x = 0.72;
  couch.position.set(BOSS_LOUNGE.x, floorY, BOSS_LOUNGE.z);
  couch.rotation.y = BOSS_LOUNGE.rotY;
  group.add(couch);
  seatable(couch, 'loft-couch', 1.8, interactables);
  colliders.push({ minX: 9.65, maxX: 10.65, minZ: 4.29, maxZ: 7.31, bottom: floorY, top: floorY + 0.95 });
  const table = coffeeTable();
  table.name = 'boss-office-coffee-table';
  table.position.set(BOSS_LOUNGE.tableX, floorY, BOSS_LOUNGE.z);
  group.add(table);
  colliders.push({ minX: 12.1, maxX: 13.9, minZ: 4.9, maxZ: 6.7, bottom: floorY, top: floorY + 0.46 });
  for (const [i, z] of BOSS_LOUNGE.chairsZ.entries()) {
    const ch = chair('#436c70');
    ch.name = `boss-office-guest-chair-${i + 1}`;
    ch.scale.setScalar(1.25);
    ch.position.set(BOSS_LOUNGE.chairsX, floorY, z);
    ch.rotation.y = Math.PI / 2;
    group.add(ch);
    seatable(ch, `boss-guest-${i + 1}`, 1.2, interactables);
    colliders.push({ minX: 14.9, maxX: 15.7, minZ: z - 0.4, maxZ: z + 0.4, bottom: floorY, top: floorY + 0.65 });
  }
  const rug = mesh(roundedBox(6.8, 0.02, 5.1, 0.4), toon('#c6ded6'), 12.9, floorY + 0.015, BOSS_LOUNGE.z, false);
  group.add(rug);
  for (const [i, x] of [12.4, 15.7].entries()) {
    const shelf = fitted('prop-bookcaseOpenLow', { w: 2.4, h: 1.5, d: 0.48 });
    if (shelf) {
      shelf.name = i ? 'boss-office-trophy-cabinet' : 'boss-office-bookcase';
      shelf.position.set(x, floorY, minZ + 0.6);
      group.add(shelf);
    }
    colliders.push({ minX: x - 1.2, maxX: x + 1.2, minZ: minZ + 0.36, maxZ: minZ + 0.84, bottom: floorY, top: floorY + 1.5 });
    if (!i) for (const bx of [-0.75, 0, 0.75]) {
      const books = fitted('prop-books', { w: 0.45 });
      if (books) { books.position.set(x + bx, floorY + 0.78, minZ + 0.6); group.add(books); }
    }
  }
  const sideTable = fitted('prop-sideTable', { w: 0.65, h: 0.55 });
  if (sideTable) { sideTable.position.set(10.3, floorY, 8.2); group.add(sideTable); }
  const lamp = fitted('prop-lampRoundFloor', { h: 1.65 });
  if (lamp) { lamp.position.set(10.05, floorY, 3.6); group.add(lamp); }

  const scope = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const leg = mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.1, 6), inkMat, Math.sin(a) * 0.2, 0.52, Math.cos(a) * 0.2);
    leg.rotation.set(Math.cos(a) * -0.35, 0, Math.sin(a) * 0.35);
    scope.add(leg);
  }
  const tube = new THREE.Group();
  const tubeGeo = new THREE.CylinderGeometry(0.1, 0.06, 0.9, 14);
  tubeGeo.rotateX(Math.PI / 2);
  tube.add(mesh(tubeGeo, toon('#ffd166'), 0, 0, 0.1));
  tube.add(mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.08, 14).rotateX(Math.PI / 2), toon(PALETTE.ink), 0, 0, 0.55));
  tube.position.y = 1.08;
  scope.add(tube);
  scope.position.set(minX + 0.9, floorY, minZ + 0.9);
  group.add(scope);
  tube.lookAt(-6, 0.8, 0);
  const telescope: Interactable = { kind: 'telescope', x: scope.position.x, y: floorY, z: scope.position.z, radius: 1.65 };
  scope.userData.interact = telescope;
  interactables.push(telescope);
  colliders.push({ minX: minX + 0.65, maxX: minX + 1.15, minZ: minZ + 0.65, maxZ: minZ + 1.15, bottom: floorY, top: floorY + 1.3 });

  for (const [i, [px, pz, s]] of [
    [maxX - 0.6, minZ + 0.6, 1],
    [maxX - 0.6, maxZ - 0.6, 1.2],
  ].entries()) {
    // Starting past the monstera, which spreads too wide for a corner this tight.
    const p = plant(floorPlant(i + 1), s);
    p.position.set(px, floorY, pz);
    group.add(p);
    const r = 0.3 * s;
    colliders.push({ minX: px - r, maxX: px + r, minZ: pz - r, maxZ: pz + r, bottom: floorY, top: floorY + 0.5 * s });
  }

  const pendantLamp = pendant();
  pendantLamp.position.set(deskX, roofY - 0.5, deskZ);
  group.add(pendantLamp);

  // The sign over the glass, for everyone downstairs: one sign, not a second one inside saying the same.
  const outside = textPlane(tr("👑 Boss Office"), { bg: '#2b2d42', color: '#fffaf3', size: 64, border: '#fffaf3' });
  outside.name = 'boss-office-sign';
  outside.scale.multiplyScalar(1.4);
  // Fit the entire sign below the roof fascia and the building's ceiling.
  outside.position.set(cx, roofY - 0.7, minZ - 0.13);
  outside.rotation.y = Math.PI;
  group.add(outside);
  return screen;
}

declare module '../types' {
  interface OfficeHandles {
    /** The monitor on the boss's desk upstairs, where Minesweeper plays (features/arcade/ui.ts). */
    bossScreen: THREE.Mesh;
  }
}

/** The loft up the stairs, over the meeting room: the boss's office. */
export const loft: Fixture<'bossScreen'> = (site) => ({ handle: { bossScreen: buildLoft(site.group, site.colliders, site.interactables, site.looks) } });
