import type { CastleView, TodayList } from '../../../shared/castle';
import type { Slice } from '../store';

declare module '../store' {
  interface Store {
    /** The castle's tables, board and line (see features/castle); null anywhere but down there. */
    castle: CastleView | null;
    /** The boss's three things for today, for a castle's board of the day; null on an office without them. */
    today: TodayList | null;
  }
  interface Topics {
    castle: true;
    today: true;
  }
}

export const castle: Slice = {
  init(s) {
    s.castle = null;
    s.today = null;
  },
  on: {
    'castle.state'(s, m) {
      s.castle = m.state;
      return ['castle'];
    },
    'castle.today'(s, m) {
      s.today = m.today;
      return ['today'];
    },
  },
  enter(s, v) {
    s.castle = v.castle ?? null;
    s.today = v.today ?? null;
    return ['castle', 'today'];
  },
};
