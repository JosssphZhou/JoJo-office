// The letter slot on the dispatcher machine (client/features/slot/mailbox.ts, server/http/routes/mailbox.ts):
// the boss writes a line in the office, posts it, and the server types it into the main conversation's
// pane (the one the owl stands for), after LETTER_PREFIX, and presses Return. Pure code both sides use.
import { CABINET } from './layout.js';

/** The one request that posts a letter: POST, a JSON body `{ text, floor }`. Not under /api/, which the herdr observer shuts. */
export const MAILBOX_PATH = '/office/mailbox';

/** The longest letter that is sent (characters). */
export const MAX_LETTER = 2000;

/** What the main conversation reads in front of every letter. */
export const LETTER_PREFIX = '来自办公室：';

/** What the page sends. The pane is the server's to choose; `floor` is only where the owl flies to fetch it. */
export interface LetterPost {
  text: string;
  floor?: string;
}

/** What the server says about a letter. */
export interface MailboxReply {
  ok: boolean;
  /** Typed and Return pressed, but the main conversation hasn't moved yet. */
  unconfirmed?: boolean;
  /**
   * Why it was not sent: nothing to send, longer than MAX_LETTER, no main conversation to be told
   * apart, the pane refused it, or the request was not one this office takes.
   */
  error?: 'empty' | 'long' | 'nomain' | 'failed' | 'refused';
}

/**
 * What every page hears once a letter has been typed into the main conversation: the floor it was posted
 * from (ANY_FLOOR, '', when the page didn't say one the office has), and when (ms since the epoch). Every
 * page on that floor shows the letter in the slot and the flag up until the owl takes it.
 *
 * The owl's trip to fetch it is no message of its own: it is the owl's usual `{ t: 'owl', owl }`
 * (shared/protocol/owl.ts), whose `trip` then has `errand: 'collect'` and `stops: [{ floor }]`.
 */
export type MailboxServerMsg = { t: 'mailbox.posted'; floor: string; at: number };

/** A letter as it is typed: on one line, without control characters. Empty when there's nothing to send. Not cut: a longer one is refused. */
export function cleanLetter(text: unknown): string {
  if (typeof text !== 'string') return '';
  return text.replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/** How long a letter is, as the limit counts it: by characters, so a Chinese one is not counted twice. */
export const letterLength = (text: string) => [...text].length;

/**
 * The letter box itself: bolted to the left side of the dispatcher machine (CABINET), its slot in its
 * front, which faces the way the machine does. `x`, `z` are its middle on the floor; `height` its top,
 * where the owl lands to take a letter; `slotY` the slot's height.
 */
export const MAILBOX = (() => {
  const side = -(CABINET.width / 2 + 0.2);
  const ahead = 0.04;
  const c = Math.cos(CABINET.rotY);
  const s = Math.sin(CABINET.rotY);
  return { x: CABINET.x + c * side + s * ahead, z: CABINET.z - s * side + c * ahead, local: { x: side, z: ahead }, rotY: CABINET.rotY, width: 0.36, depth: 0.4, height: 1.2, slotY: 1.0 } as const;
})();
