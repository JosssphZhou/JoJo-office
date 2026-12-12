// Quaternius's Coin (CC0), from Poly Pizza: the coins in the lobby's jar. See models/quaternius-coin/SOURCES.md.
import coinUrl from '../../models/quaternius-coin/gacha-coin.glb?url';

/** The coin's model, loaded before the office is built (the jar takes it with model()). */
export const GACHA_MODELS = {
  'gacha-coin': { url: coinUrl, preload: true },
} as const;
