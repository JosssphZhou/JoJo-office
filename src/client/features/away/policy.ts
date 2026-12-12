// When the boss's page says what about being away (see index.ts). Plain code with no page or scene in it,
// so tests/away-client.test.ts runs it as it is.

import type { AwayPick, AwayState } from '../../../shared/away';
import type { AwayClientMsg, AwayView } from '../../../shared/protocol/away';

/** At most one `away.back` in this long (ms). */
export const BACK_GAP_MS = 30_000;
/** Just after leaving, the click or key that did it is still landing: this long (ms) of anything doesn't count as back. */
export const LEAVE_GRACE_MS = 2_000;

/** Whether the boss isn't to be seen in the office in `state`: out the door or off on the bike. Gone quiet, they doze off where they are. */
export const isGone = (state: AwayState | undefined): boolean => state === 'out' || state === 'ride';

/** Whether someone called `myName` is the boss the office keeps track of; never while it doesn't (`away` null). */
export function isBoss(away: AwayView | null, myName: string | undefined): boolean {
  return !!away && !!myName && !!away.name && myName.trim() === away.name.trim();
}

/**
 * Whether anything the boss does on their page (a key, a click, a step) is to be sent as `away.back`:
 * only while they're away, not in the moment right after they left, and at most once in BACK_GAP_MS
 * each time they're away (back from a smoke and off on another, the next back goes at once).
 */
export class BackGate {
  private state: AwayState = 'here';
  private leftAt = -Infinity;
  private sentAt = -Infinity;

  /** The office says the boss is in `state` now (`now` in ms, the same clock as `touch`). */
  saw(state: AwayState, now: number) {
    if (state !== 'here' && this.state === 'here') {
      this.leftAt = now;
      this.sentAt = -Infinity;
    }
    this.state = state;
  }

  /** The boss did something at `now`: true when that's to go to the office as `away.back`. */
  touch(now: number): boolean {
    if (this.state === 'here' || now - this.leftAt < LEAVE_GRACE_MS || now - this.sentAt < BACK_GAP_MS) return false;
    this.sentAt = now;
    return true;
  }
}

/** Whether the boss's cigarette stays lit past the smoke break's usual end: they're away on it. */
export const keepsLit = (away: AwayView | null, myName: string | undefined): boolean => isBoss(away, myName) && away?.status.state === 'smoke';

/**
 * Everything the page sends about being away, and only ever from the boss's own page on an office that
 * keeps track of them (`away` not null): the way out at the front door, the bike, and back.
 */
export class AwayOutbox {
  private gate = new BackGate();
  private pending: { state: 'out' | 'ride'; since: number; name: string; sentAt: number } | null = null;

  constructor(private send: (m: AwayClientMsg) => void) {}

  /** The office says this about the boss now (`now` in ms, the clock `touch` is given). */
  saw(away: AwayView | null, now: number) {
    this.gate.saw(away?.status.state ?? 'here', now);
  }

  /** Whether the front door opens its way out for you. */
  doorOpens(away: AwayView | null, myName: string | undefined): boolean {
    return isBoss(away, myName);
  }

  /** A button at the front door. False when it isn't yours to press. */
  out(away: AwayView | null, myName: string | undefined, pick: AwayPick, now = performance.now()): boolean {
    if (!isBoss(away, myName)) return false;
    this.pending = { state: pick === 'ride' ? 'ride' : 'out', since: away!.status.since, name: away!.name, sentAt: now };
    this.send({ t: 'away.out', pick });
    return true;
  }

  /** Off on the bike. False when it isn't yours, or you're already on it. */
  ride(away: AwayView | null, myName: string | undefined, now = performance.now()): boolean {
    if (!isBoss(away, myName) || away?.status.state === 'ride') return false;
    this.pending = { state: 'ride', since: away!.status.since, name: away!.name, sentAt: now };
    this.send({ t: 'away.ride' });
    return true;
  }

  /** Called only for a live server update, never a welcome or floor snapshot. */
  confirmed(away: AwayView | null, myName: string | undefined, now: number): 'out' | 'ride' | null {
    const p = this.pending;
    if (!p) return null;
    if (!isBoss(away, myName) || away?.name !== p.name || now - p.sentAt > 10_000) {
      this.pending = null;
      return null;
    }
    if (away!.status.state !== p.state || away!.status.since <= p.since) return null;
    this.pending = null;
    return p.state;
  }

  /** A key, a click or a step of yours at `now`: back, if you're the boss and away (see BackGate). */
  touch(away: AwayView | null, myName: string | undefined, now: number) {
    if (isBoss(away, myName) && this.gate.touch(now)) this.send({ t: 'away.back' });
  }
}

/** When the boss said they'd be back (ms), as the sign puts it: the hour and minute, or '' with no time. */
export function backAt(until: number | null, fmt: (d: Date) => string = (d) => d.toTimeString().slice(0, 5)): string {
  return until ? fmt(new Date(until)) : '';
}
