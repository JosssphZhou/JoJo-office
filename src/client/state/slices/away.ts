import type { AwayView } from '../../../shared/protocol/away';
import type { Slice } from '../store';

declare module '../store' {
  interface Store {
    /**
     * Who the office crowns and whether they're at the computer (see features/away); null while the
     * office doesn't keep track, which is when the front door has no way out and the bike isn't there.
     */
    away: AwayView | null;
  }
  interface Topics {
    away: true;
  }
}

export const away: Slice = {
  init(s) {
    s.away = null;
  },
  on: {
    away(s, m) {
      s.away = { name: m.name, status: m.status };
      return ['away'];
    },
  },
  enter(s, v) {
    s.away = v.away ?? null;
    return ['away'];
  },
};
