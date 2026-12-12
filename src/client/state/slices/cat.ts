import type { CatState } from '../../../shared/cat';
import type { Slice, Store } from '../store';

declare module '../store' {
  interface Store {
    /** The cat on your floor, and when (performance.now()) the leg it's on began. */
    cat: CatState | null;
    catStart: number;
  }
  interface Topics {
    cat: true;
  }
}

function setCat(s: Store, cat: CatState | null) {
  s.cat = cat;
  s.catStart = performance.now() - (cat?.elapsed ?? 0);
}

export const cat: Slice = {
  init(s) {
    s.cat = null;
    s.catStart = 0;
  },
  on: {
    cat(s, m) {
      setCat(s, m.cat);
      return ['cat'];
    },
  },
  enter(s, v) {
    setCat(s, v.cat);
    return ['cat'];
  },
};
