// The lobby's coin jar and capsule machine (shared/gacha.ts).
import type { GachaView, PrizeId, Rarity } from '../gacha.js';

export type { GachaView } from '../gacha.js';

export type GachaClientMsg =
  /** Turns the capsule machine's crank: a draw, for GACHA_PRICE coins. Only the boss, only in the lobby. */
  { t: 'gacha.draw' };

export type GachaServerMsg =
  /** The jar and the prizes won now, to everyone; `dropped` when a merge has just put a coin in. */
  | ({ t: 'gacha.coins'; dropped?: true } & GachaView)
  /** `by` drew `prize` (as rare as `rarity`), to everyone in the lobby: the machine turns and the capsule drops. */
  | { t: 'gacha.drawn'; by: string; prize: PrizeId; rarity: Rarity }
  /** Whether this page may draw: the boss's, and nobody else's. Sent to it alone, once it's in. */
  | { t: 'gacha.you'; draw: boolean };
