// The whiteboard as a Linear board. On a floor that comes from herdr, the rolling whiteboard shows the
// floor's Linear board (three columns of cards, read by the server from Linear, see server/linear/)
// and E, or a click, opens the matching page of linear.app in a new tab. Linear's pages can't be
// framed in the office, so they open beside it. A floor whose Linear board has no card at all has no whiteboard
// on the wall. On every other floor the whiteboard stays the drawing board. The lobby's board, the boss's three things
// of the day, is up in the boss's office (today.ts): the lobby's north wall is our products' (shared/lobby-boards.ts).
import type { LinearBoard } from '../../../shared/linear';
import { showcaseOn } from '../../../shared/lobby-boards';
import type { Ctx } from '../../core/context';
import { store } from '../../state';
import { drawBoard } from './draw';
import { boardSummary, emptyBoard, installTodayBoard, openBoard, type TodayBoard } from './today';

/** How often the page asks the server for the board; the server itself reads Linear every 90 s. */
export const POLL_MS = 30_000;

export interface LinearWhiteboard {
  /** Whether the floor you're on shows its Linear board on the whiteboard. */
  showing(): boolean;
  /** What the hint bar says about the board. */
  summary(): string;
  /** Opens the board's Linear page in a new tab. */
  open(): void;
  /** The boss's three things of the day, upstairs. */
  today: TodayBoard;
}

export function installLinear(ctx: Ctx): LinearWhiteboard {
  const boards = new Map<string, LinearBoard>();
  /**
   * Whether this office reads a Linear workspace, learned from the first board the server sends. Until then, and for
   * good if the server only has sample cards (no Linear key on its machine), the whiteboard stays a drawing board.
   */
  let linear: 'unknown' | 'on' | 'off' = 'unknown';
  const face = document.createElement('canvas');
  let floor: string | null = null;
  let timer = 0;
  let token = 0;

  const herdrFloor = () => store.floors.find((f) => f.id === store.floor)?.addedBy === 'herdr';
  const here = () => (floor ? boards.get(floor) : undefined);
  const putAway = () => void (ctx.office.whiteboard.group.visible = !(floor && linear === 'on' && emptyBoard(here())));
  const paint = () => {
    drawBoard(face, here() ?? null);
    ctx.office.whiteboard.cover(face);
    putAway();
  };

  async function load(id: string) {
    const mine = ++token;
    try {
      const res = await fetch(`/linear/board?floor=${encodeURIComponent(id)}`, { cache: 'no-store' });
      if (!res.ok) return;
      const board = (await res.json()) as LinearBoard;
      if (board.sample) {
        linear = 'off';
        sync();
        return;
      }
      linear = 'on';
      boards.set(id, board);
      if (mine === token && floor === id) paint();
    } catch {
      // keep what the board shows
    }
  }

  function sync() {
    const next = herdrFloor() && linear !== 'off' && !showcaseOn(store.floor) ? store.floor : null;
    if (next === floor) return;
    floor = next;
    putAway();
    window.clearInterval(timer);
    if (!floor) return;
    if (linear === 'on') paint();
    void load(floor);
    timer = window.setInterval(() => {
      if (floor && !document.hidden) void load(floor);
    }, POLL_MS);
  }
  store.on('floor', sync);
  store.on('floors', sync);
  sync();

  return {
    showing: () => linear === 'on' && !!floor,
    summary: () => boardSummary(here()),
    open: () => openBoard(here()),
    today: installTodayBoard(ctx, POLL_MS),
  };
}
