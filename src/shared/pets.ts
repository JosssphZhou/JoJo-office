// What the office's pets (the dog, 不理, and the cat, 卡皮) share.

/** A rectangle of the floor. */
export interface Area {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/**
 * The part of the floor the overview's fixed camera sees (see features/overview/index.ts: it looks at
 * (-5.5, -1.6) and keeps 23 by 19 meters in view). A floor that is only watched, never walked about in,
 * keeps its pets inside it, so they can always be seen.
 */
export const OVERVIEW_AREA: Area = { minX: -16.4, maxX: 5.4, minZ: -10.4, maxZ: 7.6 };

/**
 * Open floor in the aisles between the desks, inside OVERVIEW_AREA: where the pets lounge when only the
 * overview is watching. None is in or right by the lobby's dressing room (shared/wardrobe-room.ts).
 */
export const OVERVIEW_SPOTS: [number, number][] = [
  [-6, 0.6],
  [-14.3, -1.3],
  [-15.4, 5.5],
  [-7.9, 0.9],
  [-3.8, -0.9],
  [2.6, 0.4],
  [-6.2, -7.6],
  [-6.2, 6.4],
];

export const inArea = (a: Area, x: number, z: number) => x >= a.minX && x <= a.maxX && z >= a.minZ && z <= a.maxZ;
