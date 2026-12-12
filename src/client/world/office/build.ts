import * as THREE from 'three';
import type { WallRect } from '../../../shared/decor';
import type { TableLayout } from '../../../shared/long-table';
import type { FloorPalette } from '../../../shared/floors';
import { street } from '../outside';
import { cars } from '../../features/cars/world';
import { awayStreet } from '../../features/away/world';
import { scenic } from '../scenic';
import { toon, toonUnique } from '../toon';
import { elevator, garageLift } from '../elevator';
import { gong } from '../../features/gong/world';
import { jukebox } from '../../features/jukebox/world';
import { bookshelf } from '../../features/bookshelf/world';
import { cabinet } from '../../features/slot/world';
import { loftWhiteboard, whiteboard } from '../../features/whiteboard/world';
import { showcaseWall } from '../../features/showcase-wall/world';
import { thanksWall } from '../../features/thanks/world';
import { wardrobeRoom } from '../../features/wardrobe/world';
import { reception } from '../../features/reception/world';
import { diceTable } from '../../features/dice/world';
import { honorWall } from '../../features/honor-wall/world';
import { gachaCorner } from '../../features/gacha/world';
import { photoBooth } from '../../features/photo-booth/world';
import { projector } from '../../features/projector/world';
import { serverRoom } from '../../features/serverroom/world';
import { robot } from '../../features/robot/world';
import { bossDesk } from '../../features/bossoffice/world';
import { stack } from '../stack';
import { tower } from '../tower';
import { hoop } from '../../features/basketball/world';
import { kitchen } from '../kitchen';
import { officeProps } from '../office-props';
import { signs } from '../desksigns';
import type { Collider, DeskView, Interactable, Office, OfficeHandles } from '../types';
import { PALETTE, floorTexture, paintPlanks, type Looks } from './materials';
import { boards, clearOfStairs, lamps, lounge, machineMonitor, nightLights, plants, rugs, tv } from './room';
import { plug, walls, type Door } from './shell';
import { balcony } from './balcony';
import { downstairs } from './ground';
import { wing } from './wing';
import { beanbags, desks, kiosks } from './seats';
import { longTable } from './long-table';
import { reviewDesk } from './review-desk';
import { meetingRoom } from './meeting-room';
import { bossCorner } from './boss-corner';
import { loft } from './loft';
import { stairGuard } from '../../features/visitor-rules/world';
import { gated, type Fixture, type Gives, type Site } from './fixture';
import type { OfficeFeatures } from '../../../shared/features';
import { BOARD_KIOSKS } from '../../../shared/board-kiosks';
import { DISPATCHER_MACHINE } from '../../../shared/dispatcher-machine';

// The office floor, put together from its fixtures (see fixture.ts): the room and its walls, the desks
// and everything else in it, the balcony, the loft and the meeting room under it, the back office, and
// the street, the garage and the rest of the building round it.

/**
 * The office floor's fixtures, in the order they're built: which is the order everything in the floor
 * is made and added in, so keep it (a new one goes where it belongs among them).
 */
function floorPlan(on: OfficeFeatures) {
  return [
    stack,
    rugs,
    nightLights,
    walls,
    balcony,
    ...downstairs(cars, street, scenic, awayStreet),
    plug,
    tower,
    desks,
    longTable,
    beanbags,
    // The board agents' kiosks, only while they're up (see BOARD_KIOSKS).
    gated(BOARD_KIOSKS, kiosks),
    boards,
    // The lounge: the TV, the couch and its table and poufs, and the jukebox in the corner.
    tv,
    machineMonitor,
    lounge,
    jukebox,
    // The dispatcher machine's cabinet, only while it's put up (see DISPATCHER_MACHINE).
    gated(DISPATCHER_MACHINE, cabinet),
    bookshelf,
    kitchen,
    plants,
    lamps,
    wing,
    signs,
    loft,
    stairGuard,
    meetingRoom,
    // The project floors' review desk in the info band, put away until the meeting feature shows it.
    reviewDesk,
    elevator,
    garageLift,
    gong,
    hoop,
    whiteboard,
    // The boss's whiteboard upstairs, with the day's three things (features/linear/today.ts).
    loftWhiteboard,
    // The lobby's showcase wall of our products, where the north wall's boards hang on the other floors (shown in the lobby only).
    showcaseWall,
    thanksWall,
    // The lobby's dressing room by the west wall: shown only there, while no long table is set out (features/wardrobe).
    wardrobeRoom,
    // The lobby's reception desk, on the right out of the elevator (shown in the lobby only).
    reception,
    // The lobby's dice table: built on every floor, up where the floor's shape has it (shared/dice.ts).
    diceTable,
    // The lobby's honor wall, on the east wall where the services board hangs on other floors (shown in the lobby only).
    honorWall,
    // The real office lobby's coin jar and capsule machine against the west wall: up where the floor's shape has them (shared/gacha.ts).
    gachaCorner,
    // The lobby's photo booth and its wall of photos: built on every floor, up where the floor's shape has it (shared/photo-booth.ts).
    photoBooth,
    // The lobby's boss's corner by the foot of the stairs: built on every floor, up where the floor's shape has it (shared/boss-corner.ts).
    bossCorner,
    // The personal parts: built only where the server says they're on (see shared/features.ts). The boss's office
    // is the loft's computer and trimmings; without it the loft is still the boss's office, with Minesweeper only.
    gated(on.projector, projector),
    gated(on.serverRoom, serverRoom),
    gated(on.robot, robot),
    gated(on.bossOffice, bossDesk),
    officeProps,
    clearOfStairs,
  ] as const;
}

/** Every field of Office some fixture on the plan gives: this fails to typecheck, naming the field, if one goes without. */
type NoneMissing<Missing extends never> = Missing;
export type EveryHandleGiven = NoneMissing<Exclude<keyof OfficeHandles, Gives<ReturnType<typeof floorPlan>[number]>>>;

export function buildOffice(features: OfficeFeatures): Office {
  const group = new THREE.Group();
  const colliders: Collider[] = [];
  const interactables: Interactable[] = [];
  const walls: WallRect[] = [];
  // What each floor paints its own way (see setLook): the walls, their trim, the planks.
  const looks: Looks = { wall: toonUnique(PALETTE.wall), trim: toonUnique(PALETTE.wallTrim), planks: [] };
  // The floor's planks, which the stack lays the floor with (and the back office its own).
  const floorTex = floorTexture();
  looks.planks.push(floorTex);
  const planks = new THREE.MeshToonMaterial({ map: floorTex, gradientMap: (toon('#fff') as THREE.MeshToonMaterial).gradientMap });
  const desks = new Map<string, DeskView>();
  const doors: Door[] = [];
  /** What the fixtures built so far give the office. */
  const given: Partial<OfficeHandles> = {};
  const site: Site = {
    group,
    colliders,
    interactables,
    wall: (wall, u, y, w, h) => void walls.push({ wall, u0: u - w / 2, u1: u + w / 2, y0: y - h / 2, y1: y + h / 2 }),
    looks,
    planks,
    desks,
    doors,
    inTheWay: [],
    get: (key) => {
      if (!(key in given)) throw new Error(`The office's ${key} isn't built yet: its fixture comes later in the plan`);
      return given[key]!;
    },
  };

  // Each fixture in turn, with what it hands back.
  const updates: ((t: number, dt: number) => void)[] = [];
  const levels: ((index: number, count: number, wings: readonly number[]) => void)[] = [];
  const tables: ((table: TableLayout | undefined) => void)[] = [];
  const plan: readonly Fixture[] = floorPlan(features);
  for (const fixture of plan) {
    const built = fixture(site);
    if (built.group) group.add(built.group);
    if (built.colliders) colliders.push(...built.colliders);
    if (built.interactables) interactables.push(...built.interactables);
    for (const [key, value] of Object.entries(built.handle ?? {})) {
      if (key in given) throw new Error(`Two of the office's fixtures give it ${key}`);
      Object.assign(given, { [key]: value });
    }
    if (built.update) updates.push(built.update);
    if (built.setLevel) levels.push(built.setLevel);
    if (built.setTable) tables.push(built.setTable);
  }

  const setLook = (p: FloorPalette) => {
    looks.wall.color.set(p.wall);
    looks.trim.color.set(p.trim);
    for (const t of looks.planks) {
      paintPlanks(t.image as HTMLCanvasElement, p);
      t.needsUpdate = true;
    }
  };

  const setLevel = (index: number, count: number, wings: readonly number[] = []) => {
    for (const level of levels) level(index, count, wings);
  };
  setLevel(0, 1);
  const setTable = (table: TableLayout | undefined) => {
    for (const apply of tables) apply(table);
  };
  setTable(undefined);

  const update = (t: number, dt: number, people: Iterable<{ x: number; y: number; z: number }>) => {
    const near = new Set<Door>();
    for (const p of people) for (const d of doors) if (Math.abs(p.y - d.y) < 1.6 && Math.hypot(p.x - d.x, p.z - d.z) < 2.4) near.add(d);
    for (const d of doors) {
      const want = near.has(d) && !d.locked ? 1 : 0;
      if (d.open === want) continue;
      d.open = want > d.open ? Math.min(1, d.open + dt * 2.5) : Math.max(0, d.open - dt * 1.6);
      d.show(d.open);
    }
    for (const d of desks.values()) {
      // A board agent waiting to be asked stands still (its own idle bob is in Worker.update).
      if (!d.vacancy.visible || !d.group.visible || d.def.station) continue;
      d.vacancy.position.y = d.vacancyY + Math.sin(t * 2 + d.def.x) * 0.06;
      d.vacancy.rotation.y = t * 1.2;
    }
    for (const u of updates) u(t, dt);
  };

  return { ...(given as OfficeHandles), group, colliders, interactables, desks, fixtures: () => walls, setLook, setLevel, setTable, update };
}
