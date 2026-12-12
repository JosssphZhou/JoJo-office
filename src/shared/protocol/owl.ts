// The owl (信鸮): the main conversation, the one herdr pane with no agent name that the boss talks to,
// shown in the office as a snowy owl in the loft instead of an employee at a desk. The server
// (server/owl/) works out its errands from the herdr source and sends the one under way to every
// browser; each page draws it on the floor it is on (client/features/owl/).
import type { WorkerInfo } from './workers.js';

/**
 * What the owl flies out for: a task brief to the employee it was dispatched to, a returned task to look
 * over, a merged pull request, and a letter the boss posted at the dispatcher machine to fetch.
 */
export type OwlErrand = 'deliver' | 'review' | 'merge' | 'collect';

/** Where an errand takes the owl: an employee's desk on a floor, for a merge the PR board of `floor` (ANY_FLOOR: whichever floor you're on), and for a letter the dispatcher machine of `floor`. */
export interface OwlStop {
  floor: string;
  workerId?: string;
  deskId?: string;
  /** The task's folder name, for a letter. */
  task?: string;
}

/** An errand under way: `elapsed` ms of its `ms` had gone when this was sent. A delivery takes every letter waiting, one stop each. */
export interface OwlTrip {
  id: number;
  errand: OwlErrand;
  stops: OwlStop[];
  ms: number;
  elapsed: number;
}

/** The owl as a page draws it. */
export interface OwlView {
  /** The main conversation's worker id, for its staff card. */
  workerId: string;
  /** The main conversation, as a staff card shows it. */
  worker: WorkerInfo;
  /** The main conversation is waiting for the boss to answer: the owl sits on the boss's desk with a letter. */
  waiting: boolean;
  trip: OwlTrip | null;
}

/** A merge whose employee isn't known: the owl circles the PR board on whichever floor you're on. */
export const ANY_FLOOR = '';

/** How long each errand takes, there and back (ms). */
export const OWL_TRIP_MS: Record<OwlErrand, number> = { deliver: 13_000, review: 16_000, merge: 15_000, collect: 12_000 };

/** The most letters one delivery carries; more wait for the next. */
export const OWL_MAX_LETTERS = 6;

/**
 * Someone called the owl over to them (the call key, features/owl/summon.ts): everyone else on their floor
 * sees it come. `news`: nobody called it, it's bringing them a new reply (features/owl/news.ts), so they
 * don't whistle. `home`: the one it flies by sent it home (the call key again, or the reply it brought read),
 * so it flies back to its perch on everyone's page.
 */
export type OwlClientMsg = { t: 'owl.call'; news?: boolean; home?: boolean };

export type OwlServerMsg =
  | { t: 'owl'; owl: OwlView | null }
  /** `id` called the owl, or it brings them a reply (`news`): it flies to them. With `home`, they sent it home. */
  | { t: 'peer.owlcall'; id: string; news?: boolean; home?: boolean };
