// The lobby's photo booth (shared/photo-booth.ts): E in the booth counts down for everyone on the floor; the boss's
// E also has their page take the picture and hand it to the office, which keeps it in the boss's photo folder and
// puts the newest on the wall beside the booth.
import type { PhotoInfo } from '../photo-booth.js';

export type { PhotoInfo } from '../photo-booth.js';

export type PhotoBoothClientMsg =
  /** E in the booth: a countdown for the whole floor, and a picture kept only when the boss pressed it. Only in the lobby. */
  { t: 'photo.shoot' };

export type PhotoBoothServerMsg =
  /** Someone pressed E in the booth, to everyone on the floor: count down from `ms` (3, 2, 1), then the flash. */
  | { t: 'photo.countdown'; by: string; ms: number }
  /**
   * To the boss's page alone, when their E started the countdown: take the picture at the flash and send it to the
   * office with this one-time `shot`, which only that signed-in boss can use, once, for a short while.
   */
  | { t: 'photo.take'; shot: string }
  /** A picture was kept: the wall's newest photos, newest first, to everyone in the lobby. */
  | { t: 'photo.wall'; photos: PhotoInfo[] };
