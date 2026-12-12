import type { Slice } from '../store';

declare module '../store' {
  interface Store {
    /** The worker to answer first on this floor, when several have their hands up and the office asks; null for none (see features/needsyou). */
    waitingFirst: string | null;
  }
  interface Topics {
    waitingFirst: true;
  }
}

export const waitingFirst: Slice = {
  init(s) {
    s.waitingFirst = null;
  },
  on: {
    'waiting.first'(s, m) {
      if (m.floorId !== s.floor) return [];
      s.waitingFirst = m.workerId;
      return ['waitingFirst'];
    },
  },
  enter(s, v) {
    s.waitingFirst = v.waitingFirst ?? null;
    return ['waitingFirst'];
  },
};
