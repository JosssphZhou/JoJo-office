import { boardLabel, northTitles } from '../board-label';
import { boardTitle } from '../board-title';
import * as THREE from 'three';
import { LOUNGE, LOUNGE_BOXES } from '../../../shared/lounge';
import { inTableWay } from '../../../shared/long-table';
import { BOARDS, DESK_CLUSTERS, LOFT, MACHINE_MONITOR, PLANTS, SEATING_BY_ID, STAIRS, STREET_Y, TV, WALL_HEIGHT, plantByWing } from '../../../shared/layout';
import { wallFacing } from '../../../shared/decor';
import type { NightParts } from '../outside';
import { mesh, roundedBox, textPlane, toon, toonUnique } from '../toon';
import type { Collider, Interactable } from '../types';
import type { Fixture } from './fixture';
import { PALETTE } from './materials';
import { coffeeTable, floorPlant, loungeCouch, pendant, plant, pouf, wallBoard } from './props';
import { seatable } from './seats';

// The room itself, past its walls and its seats: the rugs, what the sky lights and darkens, the boards
// on the walls, the TV and the machine's monitor, the lounge, the plants and the lamps.

declare module '../types' {
  interface OfficeHandles {
    /** Lights, windows and glass for the sky to change with the time of day and the weather. */
    night: NightParts;
    boardMeshes: Record<keyof typeof BOARDS, THREE.Mesh>;
    /** The services board with the sign over it, and where you press E at it: the lobby doesn't put it up (shared/lobby-boards.ts). */
    servicesBoard: { group: THREE.Group; interactable: Interactable };
    /** The Issues board, the task queue and the PR board with their paper titles, and where you press E at each: the lobby hangs the products there instead (features/lobby-boards). */
    northBoards: { group: THREE.Group; interactables: Interactable[] };
    tvScreen: THREE.Mesh;
    /** The monitor on the west wall showing how busy the office's machine is (features/boards/machine.ts). */
    machineScreen: THREE.Mesh;
    /** That monitor, bezel and all: the lobby doesn't put it up either. */
    machineMonitor: THREE.Group;
    /** The potted plants round the room, in PLANTS' order. At Christmas world/holiday.ts hides their leaves (plantLeaves()) and stands a little tree in each pot. */
    plants: THREE.Group[];
  }
}

/** Rugs under each desk cluster, there with the desks: put away at a long table, which has its own, and in the lobby, whose table for nobody is none. */
export const rugs: Fixture = (site) => {
  const group = new THREE.Group();
  DESK_CLUSTERS.forEach(([x, z], i) => {
    group.add(mesh(roundedBox(4.3, 0.02, 4.6, 0.6), toon(PALETTE.rugs[i]), x, 0.011, z, false));
  });
  site.group.add(group);
  return { setTable: (table) => void (group.visible = !table) };
};

/** What the sky lights and darkens (see NightParts), which everything after it that has any adds to. */
export const nightLights: Fixture<'night'> = () => ({
  handle: {
    night: {
      bulbs: [],
      halos: [],
      lamps: [],
      windows: [],
      street: STREET_Y,
      clouds: toonUnique('#ffffff'),
      wetGlass: new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false, visible: false }),
      glows: [],
    },
  },
});

/** Cork boards on the walls. The services board and its sign, and the north wall's three with theirs, hang in groups of their own, which the lobby puts away. */
export const boards: Fixture<'boardMeshes' | 'servicesBoard' | 'northBoards'> = (site) => {
  const boardMeshes = {} as Record<keyof typeof BOARDS, THREE.Mesh>;
  const services = new THREE.Group();
  const north = new THREE.Group();
  site.group.add(services, north);
  let servicesSpot: Interactable | undefined;
  const northSpots: Interactable[] = [];
  for (const key of Object.keys(BOARDS) as (keyof typeof BOARDS)[]) {
    const b = BOARDS[key];
    // Out from the wall, the way the board faces.
    const nx = Math.sin(b.rotY);
    const nz = Math.cos(b.rotY);
    // The queue is a whiteboard in an aluminium frame; the others hang in wood.
    const frameColor = key === 'queue' ? '#aab4be' : PALETTE.wood;
    const { group: bg, face } = wallBoard(b.width, b.height, frameColor);
    bg.position.set(b.x + nx * 0.08, b.y, b.z + nz * 0.08);
    bg.rotation.y = b.rotY;
    (key === 'services' ? services : north).add(bg);
    boardMeshes[key] = face;
    if (key !== 'services') {
      // The north-wall paper titles: the group's origin is the board's middle on the wall at the floor.
      const title = boardTitle(boardLabel(key, b.label), northTitles(), 0.22);
      title.position.set(b.x - nx * 0.08, 0, b.z - nz * 0.08);
      title.rotation.y = b.rotY;
      north.add(title);
    } else {
      const label = textPlane(boardLabel(key, b.label), { bg: 'sign', size: 64 });
      // Snug on the top of the frame, flat on the wall: down out of the height where the task cards hang.
      label.scale.multiplyScalar(1.1);
      label.position.set(b.x + nx * 0.04, b.y + b.height / 2 + 0.3, b.z + nz * 0.04);
      label.rotation.y = b.rotY;
      services.add(label);
    }
    const it: Interactable = { kind: key, x: b.x + nx * 1.6, z: b.z + nz * 1.6, radius: 2.4 };
    site.interactables.push(it);
    bg.userData.interact = it;
    if (key === 'services') servicesSpot = it;
    else northSpots.push(it);
    // The board and its label above it, up to the ceiling.
    const wall = wallFacing(b.rotY);
    const bottom = b.y - (b.height + 0.3) / 2;
    site.wall(wall, wall === 'north' || wall === 'south' ? b.x : b.z, (bottom + WALL_HEIGHT) / 2, b.width + 0.3, WALL_HEIGHT - bottom);
  }
  return { handle: { boardMeshes, servicesBoard: { group: services, interactable: servicesSpot! }, northBoards: { group: north, interactables: northSpots } } };
};

/** Lounge: the TV on the east wall. */
export const tv: Fixture<'tvScreen'> = (site) => {
  const tvGroup = new THREE.Group();
  tvGroup.add(mesh(roundedBox(TV.width + 0.3, 0.14, TV.height + 0.3, 0.12), toon(PALETTE.ink), 0, 0, 0));
  (tvGroup.children[0] as THREE.Mesh).rotation.x = Math.PI / 2;
  const tvScreen = new THREE.Mesh(new THREE.PlaneGeometry(TV.width, TV.height), new THREE.MeshBasicMaterial({ color: '#1b1d2e' }));
  tvScreen.position.z = 0.08;
  tvGroup.add(tvScreen);
  tvGroup.position.set(TV.x - 0.1, TV.y, TV.z);
  tvGroup.rotation.y = -Math.PI / 2;
  site.group.add(tvGroup);
  const it: Interactable = { kind: 'tv', x: TV.x - 2, z: TV.z, radius: 3.2 };
  site.interactables.push(it);
  tvGroup.userData.interact = it;
  site.wall('east', TV.z, TV.y, TV.width + 0.3, TV.height + 0.3);
  return { handle: { tvScreen } };
};

/** The machine monitor between the west windows, facing the desks. */
export const machineMonitor: Fixture<'machineScreen' | 'machineMonitor'> = (site) => {
  const monitor = new THREE.Group();
  const bezel = mesh(roundedBox(MACHINE_MONITOR.width + 0.16, 0.1, MACHINE_MONITOR.height + 0.16, 0.06), toon(PALETTE.ink), 0, 0, 0);
  bezel.rotation.x = Math.PI / 2;
  monitor.add(bezel);
  const machineScreen = new THREE.Mesh(new THREE.PlaneGeometry(MACHINE_MONITOR.width, MACHINE_MONITOR.height), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
  machineScreen.position.z = 0.06;
  monitor.add(machineScreen);
  monitor.position.set(MACHINE_MONITOR.x + 0.07, MACHINE_MONITOR.y, MACHINE_MONITOR.z);
  monitor.rotation.y = Math.PI / 2;
  site.group.add(monitor);
  site.wall('west', MACHINE_MONITOR.z, MACHINE_MONITOR.y, MACHINE_MONITOR.width + 0.2, MACHINE_MONITOR.height + 0.2);
  return { handle: { machineScreen, machineMonitor: monitor } };
};

/** The rest of the lounge: the couch, the coffee table, its rug, and a pouf either side. */
export const lounge: Fixture = (site) => {
  // The couch, its back to the room, turned from the model's +z to face the TV on the east wall (+x).
  const couch = loungeCouch();
  couch.position.set(LOUNGE.couch.x, 0, LOUNGE.couch.z);
  couch.rotation.y = Math.PI / 2;
  site.group.add(couch);
  // Its top on the seat cushions, so someone standing on the couch stands on them.
  site.colliders.push({ ...LOUNGE_BOXES.couch, top: 0.47 });
  seatable(couch, 'couch', 2.6, site.interactables);

  const table = coffeeTable();
  table.position.set(LOUNGE.table.x, 0, LOUNGE.table.z);
  site.group.add(table);
  site.colliders.push({ ...LOUNGE_BOXES.table, top: 0.46 });
  const rug = mesh(roundedBox(LOUNGE.rug.width, 0.02, LOUNGE.rug.depth, 1.2), toon('#ffc6ff'), LOUNGE.rug.x, 0.011, LOUNGE.rug.z, false);
  site.group.add(rug);

  // A pouf either side of the lounge (the seats still called beanbags), turned to the TV like whoever sits on it.
  for (const [i, { color, x, z }] of LOUNGE.poufs.entries()) {
    const id = `lounge-beanbag-${i + 1}`;
    const seat = pouf(color);
    seat.position.set(x, 0, z);
    seat.rotation.y = SEATING_BY_ID.get(id)!.rotY;
    site.group.add(seat);
    // Its top on the pouf's, the button in the middle of it.
    site.colliders.push({ minX: x - 0.5, maxX: x + 0.5, minZ: z - 0.5, maxZ: z + 0.5, top: 0.42 });
    seatable(seat, id, 1.4, site.interactables);
  }
  return {};
};

/** Plants around the room: the ones in the way into the back office go while it's built out (see the wing), and the ones in the way of the long table's chairs while it's there. */
export const plants: Fixture<'plants'> = (site) => {
  const pots: THREE.Group[] = [];
  const spots: { group: THREE.Group; collider: Collider; at: readonly [number, number]; out: boolean }[] = [];
  for (const [i, spot] of PLANTS.entries()) {
    const [x, z, s] = spot;
    const p = plant(floorPlant(i), s);
    p.position.set(x, 0, z);
    site.group.add(p);
    pots.push(p);
    const r = 0.3 * s;
    const collider: Collider = { minX: x - r, maxX: x + r, minZ: z - r, maxZ: z + r, top: 0.5 * s };
    site.colliders.push(collider);
    if (plantByWing(spot)) site.inTheWay.push({ group: p, collider });
    spots.push({ group: p, collider, at: [x, z], out: false });
  }
  return {
    handle: { plants: pots },
    setTable(table) {
      for (const spot of spots) {
        const out = inTableWay(table, spot.at[0], spot.at[1]);
        if (out === spot.out) continue;
        spot.out = out;
        spot.group.visible = !out;
        const i = site.colliders.indexOf(spot.collider);
        if (out && i >= 0) site.colliders.splice(i, 1);
        else if (!out && i < 0) site.colliders.push(spot.collider);
      }
    },
  };
};

/**
 * Ceiling lamps (cartoon pendants), hung on long cords down from the high ceiling: over each desk
 * cluster and the lounge. They stay up at a long table too: their halos at night are part of the sky
 * (built once), so the lamps they glow round have to stay (the table's first line of lamps is over them).
 */
export const lamps: Fixture = (site) => {
  const night = site.get('night');
  const lampY = 4.05;
  for (const [x, z] of [...DESK_CLUSTERS, [LOUNGE.table.x, LOUNGE.table.z]]) {
    const lamp = pendant(WALL_HEIGHT - lampY);
    lamp.position.set(x, lampY, z);
    site.group.add(lamp);
    night.halos.push({ at: new THREE.Vector3(x, lampY - 0.12, z), size: 1.3, color: '#ffe08a' });
  }
  return {};
};

/**
 * Pictures stay clear of the stairs (step by step, so they can hang above them) and of what's on the
 * loft's walls upstairs, as buildLoft places it: the couch and the sign.
 */
export const clearOfStairs: Fixture = (site) => {
  const run = (STAIRS.toX - STAIRS.fromX) / STAIRS.steps;
  const rise = LOFT.y / STAIRS.steps;
  for (let i = 1; i <= STAIRS.steps; i++) site.wall('south', STAIRS.fromX + (i - 0.5) * run, (i * rise) / 2, run, i * rise);
  const loftZ = (LOFT.minZ + LOFT.maxZ) / 2;
  site.wall('east', loftZ, LOFT.y + 0.5, 2.4, 1);
  site.wall('south', LOFT.maxX - 3, LOFT.y + 1.9, 2.6, 0.6);
  return {};
};
