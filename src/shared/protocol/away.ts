// The boss stepping away from the computer (see shared/away.ts): a smoke on the balcony, out the front
// door or off on the bike, and back again. Only the boss's own signed-in page is listened to.

import type { AwayPick, AwayStatus } from '../away.js';

/**
 * The figure needs only the state and start time. The office entrance also receives the estimated
 * return time; the LAN visitor entrance omits it. Source and file path stay on the office's computer.
 */
export type AwayShown = Pick<AwayStatus, 'state' | 'since'> & Partial<Pick<AwayStatus, 'until'>>;

/** Who the office crowns (AGENT_OFFICE_KING), and whether they're at the computer. */
export interface AwayView {
  name: string;
  status: AwayShown;
}

export type AwayClientMsg =
  /** Out the front door, for an hour, half a day or a ride. */
  | { t: 'away.out'; pick: AwayPick }
  /** Off on the bike from the garage. */
  | { t: 'away.ride' }
  /** Back at the computer: sent at most every 30 seconds while away. */
  | { t: 'away.back' };

export type AwayServerMsg =
  /** The boss's state changed: sent to everyone. */
  { t: 'away' } & AwayView;
