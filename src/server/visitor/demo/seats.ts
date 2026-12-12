// Where the demo's employees sit at their floor's long table (shared/long-table.ts): the people at
// work in the middle, the ones waiting for a reply next to them, anyone resting at the two ends, and
// nobody moves unless what they are doing changed.
//
// This is the rule the office's own floors go by (server/herdr/seating.ts), without a manager at the
// head. It is written again here, not imported, because the visitor server loads nothing of the herdr
// source (tests/visitor-isolation.test.ts); tests/visitor-demo.test.ts holds the two to the same seats.
import { TABLE_SEATS, layoutFor, seatOrder, type TableLayout } from '../../../shared/long-table.js';
import type { WorkerStatus } from '../../../shared/protocol/workers.js';

export type SeatKind = 'working' | 'waiting' | 'rest';

/**
 * What a demo employee counts as at the table. A raised hand is waiting, as on the office's own floors.
 * Everyone else counts as at work, the ones between two tasks too: here that lasts a minute or two (a
 * handoff waiting for its review, a breath before the next task, a reviewer between two changes), and
 * going to the end of the table and back each time would keep the whole floor changing seats, so that
 * someone a visitor walked up to has gone by the time they get there.
 */
export const seatKind = (status: WorkerStatus): SeatKind => (status === 'needs_input' ? 'waiting' : 'working');

export interface Sitter {
  id: string;
  kind: SeatKind;
  /** Where they sit now, if anywhere. */
  seat?: string;
}

const KINDS: readonly SeatKind[] = ['working', 'waiting', 'rest'];
const PLACE = new Map(TABLE_SEATS.map((d) => [d.id, d]));
const apart = (a: string, b: string) => {
  const p = PLACE.get(a);
  const q = PLACE.get(b);
  return p && q ? Math.hypot(p.x - q.x, p.z - q.z) : Infinity;
};

/** The table for `people` and the seat each takes. */
export function arrangeTable(people: readonly Sitter[]): { layout: TableLayout; seats: Map<string, string> } {
  const layout = layoutFor(people.length, false);
  const order = seatOrder(layout);
  const sitting = people.slice(0, order.length);

  // The stretch of the table for each kind: so many seats from the middle, the workers' first.
  const stretch = new Map<string, SeatKind>();
  let at = 0;
  for (const kind of KINDS) {
    const end = at + sitting.filter((p) => p.kind === kind).length;
    for (; at < end; at++) stretch.set(order[at], kind);
  }

  const seats = new Map<string, string>();
  const free = new Set(order);
  const unseated: Sitter[] = [];
  for (const p of sitting) {
    if (p.seat && free.has(p.seat) && stretch.get(p.seat) === p.kind) {
      seats.set(p.id, p.seat);
      free.delete(p.seat);
    } else unseated.push(p);
  }
  // Those who had a seat go first, each to the nearest free one of their stretch; newcomers take what's left, middle first.
  for (const p of [...unseated.filter((p) => p.seat), ...unseated.filter((p) => !p.seat)]) {
    const mine = order.filter((id) => free.has(id) && stretch.get(id) === p.kind);
    const near = p.seat;
    const seat = near && mine.length ? mine.reduce((best, id) => (apart(id, near) < apart(best, near) ? id : best)) : mine[0];
    if (!seat) continue;
    seats.set(p.id, seat);
    free.delete(seat);
  }
  return { layout, seats };
}
