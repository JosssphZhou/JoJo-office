import type { HonorWall } from '../../../shared/honor-wall';
import type { Slice } from '../store';

declare module '../store' {
  interface Store {
    /** What the lobby's honor wall shows: its weeks, this week's ranking and the milestones (null off the lobby, and outside the herdr office). */
    honorWall: HonorWall | null;
  }
  interface Topics {
    honorWall: true;
  }
}

export const honorWall: Slice = {
  init(s) {
    s.honorWall = null;
  },
  on: {
    'honor.wall'(s, m) {
      s.honorWall = m.wall;
      return ['honorWall'];
    },
  },
  enter(s, v) {
    s.honorWall = v.honor ?? null;
    return ['honorWall'];
  },
};
