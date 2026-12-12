// The counselor in the lobby (client/features/counselor, server/counselor): the boss walks up, presses E
// and talks with a Claude pane in herdr through a game dialog box. Her name on the page comes from the
// features (counselorName); which pane she is and where its transcript lives stay on the server. Pure code
// both sides use.
import { COUNSELOR_PLACE } from './counselor-place.js';
import { tableOf, type FloorShape } from './long-table.js';

/** What the page asks: POST `say` with `{ text }` to talk; GET `said?after=<key>` for her latest words, held open until they change. */
export const COUNSELOR_PATH = { say: '/counselor/say', said: '/counselor/said' } as const;

/** The longest message that is sent (characters). */
export const MAX_COUNSELOR_TEXT = 2000;

/** How long `said` holds a request open waiting for something new (ms). */
export const COUNSELOR_WAIT_MS = 25_000;

export type CounselorError = 'refused' | 'empty' | 'long' | 'unavailable' | 'away' | 'busy' | 'failed';

/** What `say` answers. */
export interface CounselorSent {
  ok: boolean;
  error?: CounselorError;
}

/**
 * What `said` answers: her last turn's words (every text block she wrote after the last prompt, tool
 * calls left out), the last prompt she was given, and whether she is still thinking about it. `key`
 * changes whenever any of that does; the page passes it back as `after`.
 */
export interface CounselorSaid {
  ok: boolean;
  error?: CounselorError;
  key?: string;
  text?: string;
  asked?: string;
  thinking?: boolean;
}

/** A message as it is typed: on one line, without control characters. Empty when there's nothing to send. Not cut: a longer one is refused. */
export function cleanCounselorText(text: unknown): string {
  if (typeof text !== 'string') return '';
  return text.replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/** How long a message is, as the limit counts it: by characters, so a Chinese one is not counted twice. */
export const counselorLength = (text: string) => [...text].length;

/**
 * The shape the walking grid takes for `floor` (shared/nav.ts): with her corner's furniture in the way on
 * her floor while she's `on`, and as it was everywhere else.
 */
export function counselorShape(shape: FloorShape, floor: string | null | undefined, on: boolean): FloorShape {
  const table = tableOf(shape);
  return on && table && floor === COUNSELOR_PLACE.floor ? { ...table, counselor: true } : shape;
}
