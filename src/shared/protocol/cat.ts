// The cat on every floor (see shared/cat.ts and server/cat.ts).
import type { CatState } from '../cat.js';

export type CatClientMsg =
  /** Give the cat on your floor a pat; it has to be within reach. */
  { t: 'cat.pet' };

export type CatServerMsg =
  /** What the cat on your floor is up to now: sent at the start of each leg of its day. */
  { t: 'cat'; cat: CatState };
