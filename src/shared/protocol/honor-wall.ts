// The lobby's honor wall (shared/honor-wall.ts): it only shows, so nothing goes to the office; the office tells
// the lobby when what it shows has changed.
import type { HonorWall } from '../honor-wall.js';

export type { HonorMilestone, HonorTop, HonorWall, HonorWeek } from '../honor-wall.js';

export type HonorWallServerMsg =
  /** What the honor wall shows changed (a merge counted, or a new week began), to everyone in the lobby. */
  { t: 'honor.wall'; wall: HonorWall };
