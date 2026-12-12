import type { OwlView } from '../../../shared/protocol/owl';
import type { Slice, Store } from '../store';

declare module '../store' {
  interface Store {
    /** The owl (the main conversation, see features/owl) and its errand; null while it's off. */
    owl: OwlView | null;
    /** When (performance.now()) the errand under way began. */
    owlStart: number;
  }
  interface Topics {
    owl: true;
  }
}

function setOwl(s: Store, owl: OwlView | null) {
  // The same errand again (the main conversation's status changed) keeps its clock.
  if (!(owl?.trip && s.owl?.trip?.id === owl.trip.id)) s.owlStart = performance.now() - (owl?.trip?.elapsed ?? 0);
  s.owl = owl;
}

export const owl: Slice = {
  init(s) {
    s.owl = null;
    s.owlStart = 0;
  },
  on: {
    owl(s, m) {
      setOwl(s, m.owl);
      return ['owl'];
    },
  },
  enter(s, v) {
    setOwl(s, v.owl ?? null);
    return ['owl'];
  },
};
