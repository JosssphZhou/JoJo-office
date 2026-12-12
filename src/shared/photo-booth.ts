// The photo booth in the lobby (client/features/photo-booth/, server/photo-booth.ts): a little booth with a backdrop
// two or three people stand in, a camera fixed on its front beam looking at them, and beside it a wall with the six
// newest photos. E in the booth counts down three, two, one and flashes for everyone on the floor; when the boss
// (the office's signed-in owner) pressed it, their page takes the picture through the booth's camera, frames it and
// hands it to the office, which keeps it as a PNG in the boss's photo folder. Pure numbers and checks both sides
// use: where it stands, what you bump into, the press-E spots, the countdown, and what a photo may be.
import type { TableLayout } from './long-table.js';

/** The floor it stands on: the lobby. */
export const PHOTO_FLOOR = 'herdr-all';

/**
 * Where the booth stands is all here: its walls, camera, rug, stops and the wall of photos follow from x, z and rotY,
 * so moving it is changing these and running tests/office-flow.test.ts.
 *
 * The booth, in the quiet south-west of the lobby's open floor: south-west of the dice table and north of the reading
 * corner by the south wall, its open front facing the dice table (north). It stands well west of the ways from the
 * elevator to the stairs, the boss's corner, the balcony doors and the docs shelf, and clear of the exit door and the
 * hoop, so nobody walks round it on their way somewhere (in the middle of the floor, at x -1, it stood beside the way
 * from the elevator to the boss's corner). The middle of its floor, the way its front faces (`rotY`, 0 = +z, a quarter turn at a time), how wide it
 * is across the front, how deep from its back wall to the front, how tall its three walls are and how thick, and how
 * high the bottom of the beam over its front is (the beam is overhead, in nobody's way).
 */
export const PHOTO_BOOTH = { x: -9.75, z: 6.95, rotY: Math.PI, width: 2.6, depth: 2.1, height: 2.3, wall: 0.12, beam: 2.1 } as const;

/** A point `u` across the booth (to the right as you look into it from the front: west when it faces north) and `v` out toward its front, on the floor. */
export function boothPoint(u: number, v: number): [x: number, z: number] {
  const { x, z, rotY } = PHOTO_BOOTH;
  // The booth's own frame turned to face rotY: `v` along the way it faces, `u` across it (as a desk's, shared/nav.ts deskPoint).
  const r = (n: number) => Math.round(n * 1e6) / 1e6;
  return [r(x + Math.cos(rotY) * u + Math.sin(rotY) * v), r(z - Math.sin(rotY) * u + Math.cos(rotY) * v)];
}

/** Each box, from the booth's own frame: `u0..u1` across and `v0..v1` along it. */
function boothBox(u0: number, u1: number, v0: number, v1: number): { minX: number; maxX: number; minZ: number; maxZ: number } {
  const [ax, az] = boothPoint(u0, v0);
  const [bx, bz] = boothPoint(u1, v1);
  return { minX: Math.min(ax, bx), maxX: Math.max(ax, bx), minZ: Math.min(az, bz), maxZ: Math.max(az, bz) };
}

/** What stands on the floor there, as boxes, and how high each goes: the back wall and the two side walls (the front is open, to walk in). */
export const PHOTO_BOXES: readonly { name: string; minX: number; maxX: number; minZ: number; maxZ: number; top: number }[] = (() => {
  const { width: w, depth: d, height: h, wall: t } = PHOTO_BOOTH;
  return [
    { name: 'back wall', ...boothBox(-w / 2, w / 2, -d / 2, -d / 2 + t), top: h },
    { name: 'side wall', ...boothBox(w / 2 - t, w / 2, -d / 2, d / 2), top: h },
    { name: 'side wall', ...boothBox(-w / 2, -w / 2 + t, -d / 2, d / 2), top: h },
  ];
})();

/** The floor inside, where people stand to be in the picture. */
export const PHOTO_INSIDE = boothBox(-PHOTO_BOOTH.width / 2 + PHOTO_BOOTH.wall, PHOTO_BOOTH.width / 2 - PHOTO_BOOTH.wall, -PHOTO_BOOTH.depth / 2 + PHOTO_BOOTH.wall, PHOTO_BOOTH.depth / 2);

/** Whether (x, z) is inside the booth: in the picture. */
export const inBooth = (x: number, z: number) => x > PHOTO_INSIDE.minX && x < PHOTO_INSIDE.maxX && z > PHOTO_INSIDE.minZ && z < PHOTO_INSIDE.maxZ;

/** The round rug inside that says where to stand: its middle and its radius. */
export const PHOTO_RUG = { at: boothPoint(0, -0.2), radius: 0.8 } as const;

/** Where you stand to take a picture, facing the camera (north): on the rug. The press-E spot. */
export const PHOTO_STAND = PHOTO_RUG.at;

/**
 * The camera, fixed under the middle of the beam just inside the front, looking down at the rug: where it is and what
 * it looks at, its field of view up and down (degrees), and the picture's size, 4 by 3. Standing on the rug, two or
 * three people side by side are in the picture head to foot.
 */
export const PHOTO_CAMERA = (() => {
  const [x, z] = boothPoint(0, PHOTO_BOOTH.depth / 2 - 0.1);
  const [lx, lz] = boothPoint(0, -PHOTO_BOOTH.depth / 2 + 0.1);
  return { at: [x, 1.9, z] as [number, number, number], look: [lx, 1.1, lz] as [number, number, number], fov: 75, width: 1024, height: 768 };
})();

/**
 * The wall of photos: the outside of the booth's east wall, facing east (`rotY`), toward the middle of the lobby. Six
 * frames, `frame` wide and high, in two rows (`rows`, the height of each row's middle) of three (`across`, how far
 * apart along the wall their middles are). The newest is at the top on the left as you look at it, the oldest at
 * the bottom on the right.
 */
export const PHOTO_WALL = (() => {
  const [x, z] = boothPoint(-PHOTO_BOOTH.width / 2, 0);
  return { x, z, rotY: PHOTO_BOOTH.rotY - Math.PI / 2, frame: { w: 0.62, h: 0.5 }, rows: [1.75, 1.15], across: 0.7 } as const;
})();

/** Where you stand to look at the wall: a meter out in front of its middle, facing it (west). */
export const PHOTO_WALL_STAND: [x: number, z: number] = [PHOTO_WALL.x + 1, PHOTO_WALL.z];

/** How far from the booth's middle the office still takes E there (the server's check: the page's reach is closer). */
export const PHOTO_REACH = 3.5;

/** How long the countdown is (ms): three, two, one, then the flash. */
export const PHOTO_COUNT_MS = 3000;
/** One picture at a time on a floor: from E until the flash has faded (ms). */
export const PHOTO_BUSY_MS = PHOTO_COUNT_MS + 1500;
/** The least time between two presses of E by one person (ms). */
export const PHOTO_EVERY_MS = 5000;
/** How long after the flash the boss's page has to hand in the picture (ms). */
export const PHOTO_HAND_IN_MS = 20_000;

/** How many photos the wall shows, newest first: a new one pushes the oldest off. */
export const PHOTOS_SHOWN = 6;
/** The largest picture the office keeps: bytes, and pixels along either side. */
export const PHOTO_MAX_BYTES = 6 * 1024 * 1024;
export const PHOTO_MAX_SIDE = 2400;

/** Where the boss's page hands in a picture (POST, a PNG and nothing else), and where each photo on the wall is (GET). */
export const PHOTO_UPLOAD_PATH = '/api/photo-booth/photo';
export const PHOTO_PREFIX = '/photo-booth/';

/** A photo's id: the date and the time in its file name (「合照-2026-10-06-143205.png」), and a number after when two were taken in the same second. */
export const PHOTO_ID = /^\d{4}-\d{2}-\d{2}-\d{6}(?:-\d{1,2})?$/;

/** The address of photo `id`. */
export const photoUrl = (id: string) => `${PHOTO_PREFIX}${id}.png`;

/** The photo a path asks for, when it is exactly the address of one: a photo's id and nothing else. */
export function photoIdOf(path: string): string | undefined {
  if (!path.startsWith(PHOTO_PREFIX) || !path.endsWith('.png')) return undefined;
  const id = path.slice(PHOTO_PREFIX.length, -'.png'.length);
  return PHOTO_ID.test(id) ? id : undefined;
}

/** A photo on the wall: its id, and when it was taken (ms since the epoch). */
export interface PhotoInfo {
  id: string;
  at: number;
}

/**
 * Floor `floor`'s table as the office lays it out: the herdr office's lobby has the photo booth on its open floor (as
 * diceTable has the dice table). Only the herdr office's: the visitor office has no photo folder to keep pictures in.
 */
export const photoTable = (floor: string, table: TableLayout): TableLayout => (floor === PHOTO_FLOOR ? { ...table, photo: true } : table);

declare module './protocol/floors.js' {
  interface FloorView {
    /** The wall's photos, newest first, in the lobby only. */
    photos?: PhotoInfo[];
  }
}
