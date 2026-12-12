// The lobby's reception desk (client/features/reception, server/reception.ts): on the right as you come out
// of the elevator, a desk with a service bell everyone on the floor hears and a guestbook whose last notes go
// up on the board behind it. Where it stands, what a note may say, and the shapes both sides use.

/** The floor it stands on: the lobby. */
export const RECEPTION_FLOOR = 'herdr-all';

/**
 * The desk, in the info band's east end west of the main aisle, its front facing the aisle and the elevator
 * (+x). `x` and `z` are its middle; `long` runs along z, `deep` along x, `top` is its top. The bell and the
 * guestbook sit on its front edge, the bell to the north; the board stands `boardBack` behind its middle.
 */
export const RECEPTION = {
  x: 4.3,
  z: -8.25,
  long: 1.6,
  deep: 1.22,
  top: 0.84,
  bellZ: -8.7,
  bookZ: -7.85,
  /** The board behind the desk: its middle's x, how wide and tall its face is, and how high its bottom is. */
  boardX: 3.35,
  boardWidth: 1.6,
  boardHeight: 1.12,
  boardBottom: 0.92,
  /** How far out in front of the desk you stand to use the bell or the book. */
  stand: 0.8,
} as const;

/** What it takes up on the floor, the board behind it included: the walking grid keeps round it on every floor. */
export function receptionBox(): { minX: number; maxX: number; minZ: number; maxZ: number } {
  const { x, z, long, deep, boardX } = RECEPTION;
  return { minX: boardX - 0.1, maxX: x + deep / 2, minZ: z - long / 2, maxZ: z + long / 2 };
}

/** Where you stand to ring the bell, and to write in the guestbook: in front of the desk. */
export const RECEPTION_STOPS = {
  bell: [RECEPTION.x + RECEPTION.deep / 2 + RECEPTION.stand, RECEPTION.bellZ] as [number, number],
  guestbook: [RECEPTION.x + RECEPTION.deep / 2 + RECEPTION.stand, RECEPTION.bookZ] as [number, number],
};

/** The longest note (characters), the longest name kept with it, how many the board shows, and how many are kept. */
export const MAX_NOTE = 60;
export const MAX_NOTE_NAME = 24;
export const NOTES_SHOWN = 12;
export const NOTES_KEPT = 50;
/** The least time between two notes, and between two rings of the bell, from one page (ms). */
export const NOTE_EVERY_MS = 5_000;
export const RING_EVERY_MS = 1_500;

/** A note in the guestbook: who wrote it (their name in the office), what, and when. `visitor` marks a LAN visitor's. */
export interface GuestNote {
  id: string;
  name: string;
  text: string;
  at: number;
  visitor?: true;
}

/** What someone arriving in the lobby is sent: the notes on the board, newest first. */
export interface ReceptionView {
  notes: GuestNote[];
}

/** Control characters, bidirectional overrides and zero-width characters: they never go into a note. */
const HIDDEN = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]+/g;

/** A note's words as they are kept and shown: on one line, no hidden characters, no markup, no angle brackets. Not cut. */
export function cleanNote(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(HIDDEN, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/[<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** How long a note is, as the limit counts it: by characters, so a Chinese one isn't counted twice. */
export const noteLength = (text: string) => [...text].length;

/** What's wrong with a cleaned note: nothing in it, or too long; null when it can go in the book. */
export function noteProblem(text: string): 'empty' | 'long' | null {
  if (!text) return 'empty';
  return noteLength(text) > MAX_NOTE ? 'long' : null;
}

/** A name as a note keeps it: cleaned the same way, and at most MAX_NOTE_NAME characters. */
export const noteName = (raw: unknown) => [...cleanNote(raw)].slice(0, MAX_NOTE_NAME).join('') || '?';
