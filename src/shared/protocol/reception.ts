// The lobby's reception desk (shared/reception.ts): the service bell and the guestbook.
import type { GuestNote } from '../reception.js';

export type { GuestNote, ReceptionView } from '../reception.js';

export type ReceptionClientMsg =
  /** Rings the bell on the desk: everyone on the floor hears it. Only in the lobby. */
  | { t: 'reception.ring' }
  /** Writes a line in the guestbook. The server cleans it, and refuses it when it's empty or too long. Only in the lobby. */
  | { t: 'reception.sign'; text: string };

export type ReceptionServerMsg =
  /** Someone rang the bell, to everyone on the floor (whoever rang it too): the one ding to play, and the bell to shake. */
  | { t: 'reception.rang'; by: string }
  /** The guestbook's notes changed: the newest ones for the board, newest first, to everyone in the lobby. */
  | { t: 'reception.notes'; notes: GuestNote[] };
