// The thanks wall (client/features/thanks/): a dark sign in the lobby listing the projects the office is
// built on. Where it hangs, and the floor it hangs on. Pure numbers both sides use (flow.ts's press-E spot).

import { FLOOR } from './layout.js';

/** The floor it hangs on: the lobby of the herdr office and of the visitor office alike. */
export const THANKS_FLOOR = 'herdr-all';

/**
 * On the east wall in the lounge, in the gap between the services board and the TV, facing into the room (-x).
 * `z` and `y` are its middle, `width` runs along the wall, `depth` is how thick the board is, and `stand` is how
 * far out from the wall you stand to read it (its press-E spot).
 */
export const THANKS_WALL = { x: FLOOR.maxX, z: -7.35, y: 2.3, width: 1.4, height: 3, depth: 0.08, stand: 1.3 } as const;

/** The stretch of the east wall it takes, along the wall (z) and up it (y). */
export function thanksWallSpan(): { u0: number; u1: number; y0: number; y1: number } {
  const { z, y, width, height } = THANKS_WALL;
  return { u0: z - width / 2, u1: z + width / 2, y0: y - height / 2, y1: y + height / 2 };
}
