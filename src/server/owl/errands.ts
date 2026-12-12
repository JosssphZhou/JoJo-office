// The owl's errands, worked out from the herdr source's poll and done one at a time. Pure, with the
// clock passed in: index.ts feeds it and sends what it says.
import { OWL_MAX_LETTERS, OWL_TRIP_MS, type OwlErrand, type OwlStop, type OwlTrip } from '../../shared/protocol/owl.js';
import type { StaffDetails } from '../../shared/protocol.js';

/** A herdr employee as one poll left him: where he sits and where his registered task stands. */
export interface Seen {
  id: string;
  paneId: string;
  floor: string;
  deskId?: string;
  staff?: StaffDetails;
}

/**
 * What changed for the owl between two polls. A task is dispatched when a pane has a registered task
 * it didn't have before (a new token: the book named it); it is returned when that task's handoff
 * starts with 状态：已交回. The first poll is history, so starting the office sends the owl nowhere.
 */
export class ErrandWatch {
  private last = new Map<string, { token?: string; stage?: string }>();
  private first = true;

  diff(seen: readonly Seen[]): { errand: OwlErrand; stop: OwlStop }[] {
    const out: { errand: OwlErrand; stop: OwlStop }[] = [];
    const next = new Map<string, { token?: string; stage?: string }>();
    for (const s of seen) {
      const token = s.staff?.task?.token;
      const stage = s.staff?.stage;
      next.set(s.paneId, { token, stage });
      if (this.first || !token || !s.deskId) continue;
      const was = this.last.get(s.paneId);
      const stop = { floor: s.floor, workerId: s.id, deskId: s.deskId, task: s.staff?.task?.name };
      if (was?.token !== token) out.push({ errand: 'deliver', stop });
      else if (stage === 'returned' && was.stage !== 'returned') out.push({ errand: 'review', stop });
    }
    this.last = next;
    this.first = false;
    return out;
  }
}

/** The most errands waiting; past it the oldest is let go (the owl can't fall an hour behind). */
const MAX_WAITING = 12;

/** The errands waiting and the one under way. A delivery takes every letter waiting (up to OWL_MAX_LETTERS) in one trip. */
export class Errands {
  private waiting: { errand: OwlErrand; stop: OwlStop }[] = [];
  private current: { id: number; errand: OwlErrand; stops: OwlStop[]; ms: number; at: number } | null = null;
  private ids = 0;

  add(errand: OwlErrand, stop: OwlStop) {
    this.waiting.push({ errand, stop });
    if (this.waiting.length > MAX_WAITING) this.waiting.shift();
  }

  /** Ends the trip that's over and starts the next; true when the trip under way changed. */
  advance(now: number): boolean {
    let changed = false;
    if (this.current && now >= this.current.at + this.current.ms) {
      this.current = null;
      changed = true;
    }
    if (!this.current && this.waiting.length) {
      const { errand } = this.waiting[0];
      let stops: OwlStop[];
      if (errand === 'deliver') {
        const letters = this.waiting.filter((w) => w.errand === 'deliver').slice(0, OWL_MAX_LETTERS);
        this.waiting = this.waiting.filter((w) => !letters.includes(w));
        stops = letters.map((w) => w.stop);
      } else {
        stops = [this.waiting.shift()!.stop];
      }
      this.current = { id: ++this.ids, errand, stops, ms: OWL_TRIP_MS[errand], at: now };
      changed = true;
    }
    return changed;
  }

  /** When the trip under way ends, if there is one. */
  endsAt(): number | undefined {
    return this.current ? this.current.at + this.current.ms : undefined;
  }

  trip(now: number): OwlTrip | null {
    const c = this.current;
    return c ? { id: c.id, errand: c.errand, stops: c.stops, ms: c.ms, elapsed: Math.max(0, Math.min(c.ms, now - c.at)) } : null;
  }
}
