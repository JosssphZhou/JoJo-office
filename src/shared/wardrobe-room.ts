// The dressing corner in the lobby (client/features/wardrobe/): open to the floor, against the west wall
// between the machine room and the ladder. From north to south along the wall: a wardrobe, and a fitting
// booth with a curtain across its front and a full-length mirror on its back wall (the building's west
// wall); outside the booth's south-east post a coat rack, and in front of the wardrobe a round rug. Pure
// numbers both sides use: where it stands, what you bump into there, the walking grid (shared/nav.ts)
// and the press-E spot (shared/flow.ts).

import { FLOOR } from './layout.js';
import { tableBoxes, tableOf, type FloorShape } from './long-table.js';

/** The floor it stands on: the lobby, of the herdr office and of the visitor office alike. */
export const WARDROBE_FLOOR = 'herdr-all';

export interface RoomBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/**
 * The fitting booth: the west wall at its back, a panel either side out from the wall (`panelZ` is the
 * north one's north face and `maxZ` the south one's south face, each `panel` thick), and its front open
 * along `frontX` with a post at either end, where the curtain runs. `height` is its posts and panels,
 * `rail` the curtain's rail. Inside it is 0.94 m across: the walking grid's half-meter cells keep 0.3 m
 * clear of everything (shared/nav.ts), and the north panel's inside face north of -1.55 leaves the row of
 * cells along z -1.25 open floor inside, so a walk over there ends in the booth, not outside it.
 */
export const WARDROBE_BOOTH = { minX: FLOOR.minX, frontX: -16.13, panelZ: -1.65, panel: 0.08, maxZ: -0.55, post: 0.06, height: 2.36, rail: 2.3 } as const;

/** The booth's inside faces, north and south: the curtain is drawn between them. */
export const BOOTH_NORTH = WARDROBE_BOOTH.panelZ + WARDROBE_BOOTH.panel;
export const BOOTH_SOUTH = WARDROBE_BOOTH.maxZ - WARDROBE_BOOTH.panel;
/** The front of its panels and posts. */
const FRONT = WARDROBE_BOOTH.frontX + WARDROBE_BOOTH.post / 2;

/** The mirror on the booth's back wall, facing into it (+x): its middle along the wall, its width, its bottom and top. */
export const WARDROBE_MIRROR = { x: FLOOR.minX, z: (BOOTH_NORTH + BOOTH_SOUTH) / 2, width: 0.8, y0: 0.14, y1: 2.14 } as const;

/** Where you stand to dress, in the booth facing the mirror (west), far enough back to see all of yourself in it: the press-E spot. */
export const WARDROBE_STAND: [x: number, z: number] = [WARDROBE_MIRROR.x + 1.35, WARDROBE_MIRROR.z];

/** Which way you face there: the mirror's way (-x). */
export const WARDROBE_FACING = -Math.PI / 2;

/**
 * Where a walk over to the booth goes first: on the floor half a meter in front of its way in, on its
 * middle line, so the last steps in are straight. Coming in at an angle, a body catches on a post.
 */
export const WARDROBE_DOORSTEP: [x: number, z: number] = [FRONT + 0.5, WARDROBE_STAND[1]];

/** What stands round the booth: the wardrobe north of it, the coat rack outside its south-east post, and the rug in front of the wardrobe. */
export const WARDROBE_FURNITURE = {
  /** Against the wall, its doors facing the floor (+x): its middle, `width` along the wall, `depth` out from it, and how tall it is (the model keeps its proportions, so it's as tall as `width` lets it be, 1.46 m). */
  wardrobe: { x: FLOOR.minX + 0.28, z: -2.17, width: 0.96, depth: 0.5, height: 1.5 },
  /** Just south of the booth's way in, not in front of it: a body (0.64 m across) walks in between it and the north post. */
  coatRack: { x: -15.85, z: -0.4, size: 0.5, height: 1.75 },
  /** The round rug, `radius` across. */
  rug: { x: -16.6, z: -2.7, radius: 0.8 },
} as const;

/** What stands on the floor there, as boxes: the booth's two panels (their posts at the front of them), the wardrobe and the coat rack. */
function solidBoxes(): (RoomBox & { name: string; top: number })[] {
  const b = WARDROBE_BOOTH;
  const { wardrobe: w, coatRack: c } = WARDROBE_FURNITURE;
  return [
    { name: 'booth north panel', minX: b.minX, maxX: FRONT, minZ: b.panelZ, maxZ: BOOTH_NORTH, top: b.height },
    { name: 'booth south panel', minX: b.minX, maxX: FRONT, minZ: BOOTH_SOUTH, maxZ: b.maxZ, top: b.height },
    { name: 'wardrobe', minX: w.x - w.depth / 2, maxX: w.x + w.depth / 2, minZ: w.z - w.width / 2, maxZ: w.z + w.width / 2, top: w.height },
    { name: 'coat rack', minX: c.x - c.size / 2, maxX: c.x + c.size / 2, minZ: c.z - c.size / 2, maxZ: c.z + c.size / 2, top: c.height },
  ];
}

/** What you bump into there, and what the walking grid keeps round. */
export const WARDROBE_BOXES = solidBoxes();

/**
 * Where its mirror is worth drawing: anyone standing in the booth, or on the floor in front of it (out to
 * 2.5 m east of the booth, from a little north of the wardrobe's middle to the ladder) looking in, sees
 * it; nobody anywhere else does.
 */
export const MIRROR_ZONE: readonly RoomBox[] = [
  { minX: WARDROBE_BOOTH.minX, maxX: FRONT, minZ: WARDROBE_BOOTH.panelZ, maxZ: WARDROBE_BOOTH.maxZ },
  { minX: FRONT, maxX: FRONT + 2.5, minZ: WARDROBE_MIRROR.z - 0.9, maxZ: WARDROBE_MIRROR.z + 1.1 },
];

export const inMirrorZone = (x: number, z: number) => MIRROR_ZONE.some((b) => x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ);

/** Whether (x, z) is inside the booth, between its panels. */
export const inBooth = (x: number, z: number) => x < FRONT && z > BOOTH_NORTH && z < BOOTH_SOUTH;

/**
 * Whether the dressing corner stands on `floor` built as `shape`: in the lobby, and only while no table is
 * set out there. No long table reaches it (their west ends stop at x -12.25), but a lobby that seats
 * people (the visitor office's, with its demo team) doesn't have it yet.
 */
export function wardrobeStands(shape: FloorShape, floor: string | null | undefined): boolean {
  const table = tableOf(shape);
  return floor === WARDROBE_FLOOR && !!table && tableBoxes(table).length === 0;
}

/** The shape the walking grid takes for `floor` (shared/nav.ts): with the dressing corner in the way where it stands. */
export function wardrobeShape(shape: FloorShape, floor: string | null | undefined): FloorShape {
  return wardrobeStands(shape, floor) ? { ...tableOf(shape)!, wardrobe: true } : shape;
}
