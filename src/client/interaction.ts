import { canLabel } from '../shared/floorplan';
import { BOARD_KIOSKS } from '../shared/board-kiosks';
import type { GhIssue, WorkerInfo } from '../shared/protocol';
import { isAsleep } from '../shared/status';
import type { Interactable } from './world/types';

export const DESK_KEYS = { KeyE: 'E', KeyP: 'P', KeyR: 'R', KeyX: 'X', KeyB: 'B', KeyC: 'C', KeyO: 'O', KeyL: 'L' } as const;
export type DeskKey = (typeof DESK_KEYS)[keyof typeof DESK_KEYS];

/**
 * What a view-only office (the herdr observer) shows no way to use: the boards that start employees,
 * hand out work, merge or close on GitHub, or change how many desks there are. The server refuses all
 * of them anyway (see shared/observer.ts). The meeting room isn't one of them: watching herdr it shows
 * the reviews under way, and calls nothing (see features/meeting/room.ts). Nor are the boards while the
 * board agents' kiosks are down (BOARD_KIOSKS): each opens its read-only list instead.
 */
const LIST_BOARDS = ['issues', 'pulls', 'queue'];
const OBSERVER_HIDDEN = new Set<string>([...(BOARD_KIOSKS ? LIST_BOARDS : []), 'expand']);
export const hiddenWhenObserving = (kind: string): boolean => OBSERVER_HIDDEN.has(kind);

/**
 * What the visitor office (shared/visitor.ts) shows no way to use, on top of the above: the boards and
 * shelves that read the office's machine (its web servers, its docs), the pictures on the walls, and the
 * TV, which only ever shows a shared screen.
 */
const VISITOR_HIDDEN = new Set<string>(['services', 'bookshelf', 'decor', 'tv']);
export const hiddenWhenVisiting = (kind: string): boolean => VISITOR_HIDDEN.has(kind);

export interface InteractionState {
  worker?: WorkerInfo;
  room: boolean;
  note: GhIssue | null;
  carrying: boolean;
  observer?: boolean;
  /** The visitor office: an employee's desk and a board robot take E (to look), and nothing else. */
  visitor?: boolean;
}

/** Whether a desk key has an action at the interaction currently in reach. */
export function interactionAvailable(it: Interactable | null, key: DeskKey, state: InteractionState): boolean {
  if (!it) return false;
  if (state.observer && hiddenWhenObserving(it.kind)) return false;
  if (state.visitor && hiddenWhenVisiting(it.kind)) return false;
  // A visitor looks: E at an employee's desk opens the card, E at a robot its list. No prompt, no sign, no shell.
  if (state.visitor && (it.kind === 'desk' || it.kind === 'station')) return key === 'E' && (it.kind === 'station' || !!state.worker);
  // A board with no kiosk by it opens its list (features/boardbots), and has no note to take.
  if ((state.observer || state.visitor) && LIST_BOARDS.includes(it.kind)) return key === 'E';
  // The board robots' kiosks open their lists (features/boardbots); an empty desk can start nothing.
  if (state.observer && !state.worker && it.kind === 'station') return key === 'E';
  if (state.observer && !state.worker && it.kind === 'desk') return false;

  // A carried issue can be handed to any desk, queued, returned/swapped, or taken into a meeting.
  if (key === 'E' && state.carrying && (it.kind === 'desk' || it.kind === 'queue' || it.kind === 'issues' || it.kind === 'meeting')) {
    return it.kind !== 'desk' || !!it.deskId;
  }

  if (it.kind === 'desk') {
    if (!it.deskId) return false;
    // Any desk can have a sign hung over it, whoever sits there (not a bean bag or a meeting chair).
    if (key === 'L') return canLabel(it.deskId);
    if (!state.worker && state.room) return key === 'E';
    if (key === 'B') return !state.worker;
    if (key === 'P' || key === 'E') return true;
    if (key === 'R') return !!state.worker && isAsleep(state.worker.status);
    return !!state.worker && (key === 'C' || key === 'X' || key === 'O');
  }

  if (it.kind === 'station') {
    if (!it.deskId) return false;
    return key === 'E' || key === 'P' || (!!state.worker && (key === 'O' || key === 'X'));
  }

  if (state.note && it.kind === 'issues') return key === 'E' || key === 'O';
  // The floor's dog talks with P (features/buli-chat), but not to a visitor.
  if (it.kind === 'dog' && key === 'P') return !state.visitor;
  if (key !== 'E') return false;

  if (it.kind === 'decor') return !!it.decorId;
  if (it.kind === 'seat') return !!it.seatId;
  if (it.kind === 'car') return it.car !== undefined;
  return true;
}
