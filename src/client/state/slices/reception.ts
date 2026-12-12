import type { GuestNote } from '../../../shared/reception';
import type { Slice } from '../store';

declare module '../store' {
  interface Store {
    /** The guestbook's newest notes, newest first, for the board behind the lobby's reception desk (empty off the lobby). */
    guestNotes: GuestNote[];
  }
  interface Topics {
    guestNotes: true;
  }
}

export const reception: Slice = {
  init(s) {
    s.guestNotes = [];
  },
  on: {
    'reception.notes'(s, m) {
      s.guestNotes = m.notes;
      return ['guestNotes'];
    },
  },
  enter(s, v) {
    s.guestNotes = v.reception?.notes ?? [];
    return ['guestNotes'];
  },
};
