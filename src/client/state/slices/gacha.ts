import type { GachaView } from '../../../shared/gacha';
import type { Slice } from '../store';

declare module '../store' {
  interface Store {
    /** The lobby's coin jar and the prizes the capsule machine has given (shared/gacha.ts): null where there's no machine. */
    gacha: GachaView | null;
    /** Whether this page may draw at the machine: the boss's (server/ws/handlers/gacha.ts). */
    gachaDraws: boolean;
  }
  interface Topics {
    gacha: true;
    gachaDraws: true;
  }
}

export const gacha: Slice = {
  init(s) {
    s.gacha = null;
    s.gachaDraws = false;
  },
  on: {
    'gacha.coins'(s, m) {
      // Everyone hears of it; only the lobby, where the jar is, keeps it.
      if (!s.gacha) return [];
      s.gacha = { coins: m.coins, earned: m.earned, won: m.won };
      return ['gacha'];
    },
    'gacha.you'(s, m) {
      s.gachaDraws = m.draw;
      return ['gachaDraws'];
    },
  },
  enter(s, v) {
    s.gacha = v.gacha ?? null;
    return ['gacha'];
  },
};
