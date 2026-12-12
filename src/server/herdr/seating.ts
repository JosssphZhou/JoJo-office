// Where each employee of a project floor sits at its long table (shared/long-table.ts).
//
// The table is ordered from its middle outward, and its seats are split into three stretches by what the
// people are doing: workers take the middle, people waiting for a reply the seats next to them (where the
// boss sees them at a glance), and everyone idle, finished or asleep the two ends. The manager has the head.
//
// Nobody moves unless they have to: a person already in the stretch for what they're doing keeps their
// seat. When someone arrives, leaves or changes what they're doing, the stretches shift by a seat at
// their edges, and only the people now outside theirs move, each to the free seat in their own stretch
// that is nearest to where they were.

import { TABLE_SEATS, headSeat, isHeadSeat, layoutFor, seatOrder, type TableLayout } from '../../shared/long-table.js';
import type { WorkerStatus } from '../../shared/protocol.js';
import type { HerdrAgent } from './mapping.js';

/** What an employee is up to, as far as the table cares. Finished and idle sit together: one is the other a moment later. */
export type SeatKind = 'working' | 'waiting' | 'rest';

export function kindOf(status: WorkerStatus): SeatKind {
  return status === 'working' ? 'working' : status === 'needs_input' ? 'waiting' : 'rest';
}

export interface Sitter {
  id: string;
  kind: SeatKind;
  /** An engineering manager: the head's seat is theirs (the first of them, when there are several). */
  manager: boolean;
  /** Where they sit now, if anywhere. */
  seat?: string;
}

const KINDS: readonly SeatKind[] = ['working', 'waiting', 'rest'];
const PLACE = new Map(TABLE_SEATS.map((d) => [d.id, d]));
const apart = (a: string, b: string) => {
  const p = PLACE.get(a), q = PLACE.get(b);
  return p && q ? Math.hypot(p.x - q.x, p.z - q.z) : Infinity;
};

/** The table for `people` and the seat each takes, in the order given (the ones past what the tables seat get none). */
export function arrange(people: readonly Sitter[]): { layout: TableLayout; seats: Map<string, string> } {
  const head = people.find((p) => p.manager && isHeadSeat(p.seat)) ?? people.find((p) => p.manager);
  const layout = layoutFor(people.length, !!head);
  const order = seatOrder(layout);
  const seats = new Map<string, string>();
  const headAt = headSeat(layout);
  if (headAt && head) seats.set(head.id, headAt);
  const sitting = people.filter((p) => p !== head || !layout.head).slice(0, order.length);

  // The stretch of the table for each kind: so many seats from the middle, the workers' first.
  const stretch = new Map<string, SeatKind>();
  let at = 0;
  for (const kind of KINDS) {
    const end = at + sitting.filter((p) => p.kind === kind).length;
    for (; at < end; at++) stretch.set(order[at], kind);
  }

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
    const seat = near ? mine.reduce((best, id) => (apart(id, near) < apart(best, near) ? id : best)) : mine[0];
    if (!seat) continue;
    seats.set(p.id, seat);
    free.delete(seat);
  }
  return { layout, seats };
}

/** An engineering manager sits at the head of the table: its agent name starts with `mgr-`, or 工程经理 is in its Chinese name or its tab's label. */
export const isManager = (a: HerdrAgent, tabLabel?: string) => (a.name ?? '').startsWith('mgr-') || /工程经理/.test(`${a.display_agent ?? ''} ${tabLabel ?? ''}`);

/** The tab labels in what `herdr tab list` printed, by tab id; none when it printed something else (the labels only help to find managers). */
export function tabLabels(out: string): Map<string, string> {
  const labels = new Map<string, string>();
  try {
    for (const t of JSON.parse(out)?.result?.tabs ?? []) if (typeof t?.tab_id === 'string' && typeof t.label === 'string') labels.set(t.tab_id, t.label);
  } catch { /* not JSON: no labels */ }
  return labels;
}

/** On a building map without the long table (the castle's): everyone keeps their desk if the map has it, and the rest take the first free ones. */
export function mapSeats(desks: readonly string[], people: readonly { id: string; seat?: string }[]): Map<string, string> {
  const seats = new Map<string, string>();
  const claimed = new Set<string>();
  for (const p of people) {
    if (!p.seat || !desks.includes(p.seat) || claimed.has(p.seat)) continue;
    claimed.add(p.seat);
    seats.set(p.id, p.seat);
  }
  for (const p of people) {
    const desk = seats.has(p.id) ? undefined : desks.find((d) => !claimed.has(d));
    if (!desk) continue;
    claimed.add(desk);
    seats.set(p.id, desk);
  }
  return seats;
}
