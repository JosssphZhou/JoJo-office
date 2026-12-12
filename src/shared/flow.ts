// How the office floor is laid out for getting about (see docs/office-flow.md): the zones it's split
// into, the aisles kept clear between them, the things that stand free on the floor, and the places you
// go to use something. The things keep their own numbers (layout.ts, serverroom.ts); this says where
// each stands as a box on the floor, so the walking grid (nav.ts) can keep round them and the tests can
// hold the floor to its plan: the aisles clear, nothing standing on anything else, and every place you
// use within reach of the elevator.

import { BALCONY_DOOR, BOOKSHELF, BOARDS, CABINET, ELEVATOR, ELEVATOR_FRONT, FLOOR, GONG, JUKEBOX, LADDER, MEETING_ROOM, MEETING_TABLE, STAIRS, TV, WHITEBOARD } from './layout.js';
import { COUNSELOR_PLACE } from './counselor-place.js';
import { DISPATCHER_MACHINE } from './dispatcher-machine.js';
import { DICE_BOXES, DICE_STAND } from './dice.js';
import { GACHA_BOXES, GACHA_STAND } from './gacha.js';
import { PLACED_STATIONS } from './board-kiosks.js';
import { REVIEW_STAND, reviewDeskBox } from './review-desk.js';
import { ROBOT } from './robot.js';
import { SERVER_ROOM, serverRoomBox } from './serverroom.js';
import { THANKS_WALL } from './thanks.js';
import { WARDROBE_BOXES, WARDROBE_STAND } from './wardrobe-room.js';
import { RECEPTION_STOPS, receptionBox } from './reception.js';
import { HONOR_STAND } from './honor-wall.js';
import { PHOTO_BOXES, PHOTO_STAND, PHOTO_WALL_STAND } from './photo-booth.js';
import { BOSS_CORNER_BOXES, BOSS_CORNER_STOPS } from './boss-corner.js';

export interface FloorBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** Where you step out of the elevator. */
export const ELEVATOR_DOOR: [x: number, z: number] = [ELEVATOR.x, ELEVATOR_FRONT + 0.5];

/**
 * The explainer-video projector: its screen pulled down from the meeting room's ceiling against the
 * east wall, past the end of the table, facing into the room (-x), with the projector hung from the
 * ceiling over the table. `rotY` is the way the screen faces, and `width` how wide it is.
 */
export const PROJECTOR = { x: FLOOR.maxX - 0.12, z: MEETING_TABLE.z - 0.1, rotY: -Math.PI / 2, width: 2.8 } as const;
/** How far out from the projector's screen you stand to use it: between the screen and the end of the table. */
export const PROJECTOR_USE = 1.3;

/** The parts of the floor, each for one thing (the 2D sketch in docs/office-flow.md has them drawn). */
export const ZONES = {
  /** The north wall's boards (the Linear whiteboard among them) with their agents, and in front of them, facing the table, the dispatcher. */
  info: { minX: FLOOR.minX + 0.4, maxX: 6, minZ: FLOOR.minZ, maxZ: -7.9 },
  /** The long table (or the desks), growing from the west end, the manager at its east head facing the team toward the main aisle. */
  work: { minX: -15.3, maxX: 4.4, minZ: -5.4, maxZ: 8 },
  /** The lobby's play island, where it sets out no long table: the dice table on its round rug (shared/dice.ts). */
  play: { minX: -14.8, maxX: 4.4, minZ: -5.6, maxZ: 8 },
  /** By the west wall: the machine room's racks behind their rope, and north of them by the window the robot's desk. */
  equipment: { minX: FLOOR.minX, maxX: -15.2, minZ: -9.5, maxZ: -4.3 },
  /** The elevator and the gong. */
  transit: { minX: ELEVATOR.x - ELEVATOR.width / 2, maxX: 13.2, minZ: FLOOR.minZ, maxZ: -7.2 },
  /** The couch and the TV, the bean bags, the jukebox and the services board. */
  lounge: { minX: 9.9, maxX: FLOOR.maxX, minZ: -12.8, maxZ: 1.8 },
  /** The meeting room, with the boss's office over it. */
  meeting: { minX: MEETING_ROOM.minX, maxX: MEETING_ROOM.maxX, minZ: MEETING_ROOM.minZ, maxZ: MEETING_ROOM.maxZ },
  /** Along the south wall: the hoop, the tea counter, the docs shelf, the balcony doors and the foot of the stairs. */
  south: { minX: FLOOR.minX, maxX: 2.8, minZ: 7.6, maxZ: FLOOR.maxZ },
  /**
   * Along the west wall between the machine room and the ladder: the lobby's dressing corner (its fitting
   * booth open to the floor, see shared/wardrobe-room.ts), and the wall north of it up to the machine room.
   */
  dressing: { minX: FLOOR.minX, maxX: -15.2, minZ: -4.2, maxZ: -0.1 },
} as const satisfies Record<string, FloorBox>;

/**
 * The aisles that stay clear. The main one runs straight down from the elevator doors, 3.6 m wide, past
 * the info band and the lounge to the meeting room's door; off it go the way west to the long table's
 * east end and the way round to the foot of the stairs up to the boss's office.
 */
export const AISLES: readonly { name: string; box: FloorBox }[] = [
  { name: 'main aisle', box: { minX: 5.9, maxX: 9.5, minZ: ELEVATOR_FRONT + 0.4, maxZ: 1.4 } },
  { name: 'to the long table', box: { minX: 4.4, maxX: 5.9, minZ: -4.8, maxZ: -1.2 } },
  { name: 'to the meeting room', box: { minX: 9.5, maxX: 11.2, minZ: 0.2, maxZ: 1.4 } },
  { name: 'down to the stairs', box: { minX: 6.7, maxX: 8.4, minZ: 1.4, maxZ: 10.4 } },
  { name: 'along the stairs', box: { minX: 1.7, maxX: 8.4, minZ: 9.4, maxZ: 10.4 } },
  { name: 'foot of the stairs', box: { minX: 1.7, maxX: STAIRS.fromX - 0.3, minZ: 10.4, maxZ: 12.4 } },
];

/** A box `w` across and `d` deep round (x, z), turned to face `rotY` (a quarter turn at a time). */
function turned(x: number, z: number, w: number, back: number, front: number, rotY: number): FloorBox {
  const q = ((Math.round(rotY / (Math.PI / 2)) % 4) + 4) % 4;
  // Facing +z (q 0): w along x, from `back` behind to `front` ahead along z.
  const [ax, bz] = q % 2 === 0 ? [w / 2, 0] : [0, w / 2];
  if (q === 0) return { minX: x - ax, maxX: x + ax, minZ: z - back, maxZ: z + front };
  if (q === 2) return { minX: x - ax, maxX: x + ax, minZ: z - front, maxZ: z + back };
  if (q === 1) return { minX: x - back, maxX: x + front, minZ: z - bz, maxZ: z + bz };
  return { minX: x - front, maxX: x + back, minZ: z - bz, maxZ: z + bz };
}

/** The dispatcher machine's cabinet: its body, and its control panel sticking out in front. */
export const cabinetBox = (): FloorBox => turned(CABINET.x, CABINET.z, CABINET.width + 0.04, CABINET.depth / 2 + 0.02, 0.45, CABINET.rotY);

/**
 * What stands free on the floor away from the walls' own fixtures: the walking grid keeps round each.
 * The boards (the Linear whiteboard too) and the projector's screen hang on the walls, and aren't here.
 * `wardrobe`: the lobby's dressing corner stands there too: the fitting booth's two panels (open floor
 * between them, to walk into), the wardrobe and the coat rack, each a piece of its own.
 * `dice`: the lobby's dice table stands there too, its top and each of its four chairs a piece of their own.
 * `gacha`: the real office's lobby has the capsule machine and the coin jar against the west wall, south of the machine room.
 * `photo`: the lobby's photo booth stands there too, its back wall and two side walls each a piece of their own (the
 * inside is open floor, to walk into).
 * `bossCorner`: the lobby's boss's corner stands there too, its armchair, chess table, two chairs and floor lamp each a piece of their own.
 */
export const freestanding = (wardrobe = false, dice = false, gacha = false, photo = false, bossCorner = false): readonly { name: string; box: FloorBox }[] => [
  ...(DISPATCHER_MACHINE ? [{ name: 'dispatcher', box: cabinetBox() }] : []),
  // Only floor one has the machine room, but its place by the west wall is kept clear on every floor.
  { name: 'machine room', box: serverRoomBox() },
  ...(wardrobe ? WARDROBE_BOXES.map(({ name, minX, maxX, minZ, maxZ }) => ({ name: `dressing room ${name}`, box: { minX, maxX, minZ, maxZ } })) : []),
  ...(dice ? DICE_BOXES.map(({ name, minX, maxX, minZ, maxZ }) => ({ name: `dice ${name}`, box: { minX, maxX, minZ, maxZ } })) : []),
  ...(gacha ? GACHA_BOXES.map(({ name, minX, maxX, minZ, maxZ }) => ({ name, box: { minX, maxX, minZ, maxZ } })) : []),
  ...(photo ? PHOTO_BOXES.map(({ name, minX, maxX, minZ, maxZ }) => ({ name: `photo booth ${name}`, box: { minX, maxX, minZ, maxZ } })) : []),
  ...(bossCorner ? BOSS_CORNER_BOXES.map(({ name, minX, maxX, minZ, maxZ }) => ({ name: `boss corner ${name}`, box: { minX, maxX, minZ, maxZ } })) : []),
  // Only the lobby has the reception desk, out of the elevator on the right; its place is kept clear on every floor too.
  { name: 'reception desk', box: receptionBox() },
  // The review desk and its chairs, in front of the gap west of the PR board: the project floors have it, and the lobby keeps its place clear.
  { name: 'review desk', box: reviewDeskBox() },
];
export const FREESTANDING = freestanding();

/** In front of something facing `rotY`, `d` out. */
const ahead = (x: number, z: number, rotY: number, d: number): [number, number] => [x + Math.sin(rotY) * d, z + Math.cos(rotY) * d];

/** Where you stand to use each thing on the floor (the press-E spots): every one has to be in reach from the elevator. */
export const stopsFor = (counselor = false, wardrobe = false, dice = false, gacha = false, photo = false, bossCorner = false): readonly { name: string; at: [x: number, z: number] }[] => [
  ...(counselor ? [{ name: 'counselor', at: COUNSELOR_PLACE.stand }] : []),
  // In the fitting booth, facing the mirror.
  ...(wardrobe ? [{ name: 'dressing room', at: WARDROBE_STAND }] : []),
  // Beside the lobby's dice table, between two of its chairs.
  ...(dice ? [{ name: 'dice table', at: DICE_STAND }] : []),
  // In front of the lobby's capsule machine by the west wall, facing it.
  ...(gacha ? [{ name: 'capsule machine', at: GACHA_STAND }] : []),
  // On the rug in the lobby's photo booth, and in front of its wall of photos.
  ...(photo ? [{ name: 'photo booth', at: PHOTO_STAND }, { name: 'photo wall', at: PHOTO_WALL_STAND }] : []),
  // In front of the armchair in the lobby's boss's corner, and behind the east chair at its chess table.
  ...(bossCorner ? BOSS_CORNER_STOPS : []),
  ...PLACED_STATIONS.map((k) => ({ name: `${k.station} agent`, at: [k.x, k.z + 1] as [number, number] })),
  ...(['issues', 'queue', 'pulls'] as const).map((b) => ({ name: `${b} board`, at: [BOARDS[b].x, BOARDS[b].z + 2.2] as [number, number] })),
  { name: 'Linear whiteboard', at: [WHITEBOARD.x, WHITEBOARD.z + 2.2] },
  // Inside the meeting room, between the end of the table and the screen.
  { name: 'projector', at: ahead(PROJECTOR.x, PROJECTOR.z, PROJECTOR.rotY, PROJECTOR_USE) },
  { name: 'machine room', at: ahead(SERVER_ROOM.x, SERVER_ROOM.z, SERVER_ROOM.rotY, SERVER_ROOM.front + 0.65) },
  { name: 'services board', at: [BOARDS.services.x - 2, BOARDS.services.z] },
  { name: 'TV', at: [TV.x - 2, TV.z] },
  { name: 'jukebox', at: [JUKEBOX.x - 1.3, JUKEBOX.z] },
  { name: 'gong', at: [GONG.x, GONG.z + 1.3] },
  { name: 'thanks wall', at: [THANKS_WALL.x - THANKS_WALL.stand, THANKS_WALL.z] },
  // The lobby's honor wall, where the services board hangs on other floors: hung on the wall, it takes no floor.
  { name: 'honor wall', at: HONOR_STAND },
  { name: 'reception bell', at: RECEPTION_STOPS.bell },
  { name: 'guestbook', at: RECEPTION_STOPS.guestbook },
  { name: 'docs shelf', at: [BOOKSHELF.x, BOOKSHELF.z - 1.2] },
  { name: 'coffee', at: [-15.7, 10.9] },
  { name: 'ladder', at: [LADDER.x + 0.6, LADDER.z] },
  { name: 'balcony doors', at: [BALCONY_DOOR.u, FLOOR.maxZ - 0.45] },
  { name: 'meeting room', at: [(MEETING_ROOM.door.x0 + MEETING_ROOM.door.x1) / 2, MEETING_ROOM.minZ + 0.8] },
  // Behind the review desk's chairs, facing its screen.
  { name: 'review desk', at: REVIEW_STAND },
  // In front of the robot's desk, a step toward the window from its middle.
  { name: 'robot corner', at: [ROBOT.x + 1.55, ROBOT.z - 0.25] },
  { name: 'foot of the stairs', at: [STAIRS.fromX - 0.7, (STAIRS.minZ + STAIRS.maxZ) / 2] },
];
export const STOPS = stopsFor(true);
