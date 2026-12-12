import { tr, trf } from '../../i18n';
// The boss's three things of the day, on the whiteboard in the boss's office upstairs (loftWhiteboard in
// features/whiteboard/world.ts): the lobby's Linear board, which the server makes the issues tagged for today
// (server/linear). It used to be the lobby's whiteboard; the lobby hangs our products there now (shared/lobby-boards.ts).
// It is read as a floor's board is (index.ts), whichever floor you are on, and hangs only while the office reads a
// Linear workspace and the board has a card on it. E, or a click, opens it on linear.app in a new tab.
import type { LinearBoard } from '../../../shared/linear';
import { LOBBY } from '../../../shared/lobby-boards';
import type { Ctx } from '../../core/context';
import { store } from '../../state';
import { toast } from '../../ui/dom';
import { boardTitle } from './copy';
import { drawBoard } from './draw';
import { isLinearUrl } from './layout';

/** A board with no card in any column: put away rather than hung up empty. */
export const emptyBoard = (b: LinearBoard | undefined): boolean => !!b && (b.kind === 'none' || b.columns.every((c) => c.total === 0));

/** What the hint bar says about board `b`. */
export function boardSummary(b: LinearBoard | undefined): string {
  if (!b) return tr("Loading Linear…");
  const [todo, doing, done] = b.columns;
  return trf("{0} · To do {1} · In progress {2} · Done {3}", boardTitle(b), todo.total, doing.total, done.total);
}

/** Opens board `b`'s page on linear.app in a new tab, or says why it can't. */
export function openBoard(b: LinearBoard | undefined): void {
  const url = b?.url ?? '';
  if (isLinearUrl(url)) window.open(url, '_blank', 'noopener');
  else toast(b?.kind === 'none' ? tr("No Linear project is linked to this floor") : tr("Linear is still loading; try again shortly"), 'warn');
}

export interface TodayBoard {
  /** What the hint bar says about it. */
  summary(): string;
  /** Opens it on linear.app. */
  open(): void;
}

export function installTodayBoard(ctx: Ctx, pollMs: number): TodayBoard {
  const wall = ctx.office.loftWhiteboard;
  const face = document.createElement('canvas');
  let board: LinearBoard | undefined;
  /** Whether the server has answered once: until then, the floors coming in are asked about it. */
  let answered = false;

  const hang = () => {
    const up = !!board && !emptyBoard(board);
    wall.hanger.visible = up;
    wall.interactable.off = !up;
  };
  hang();

  async function load() {
    // Only an office from herdr has the lobby, whose board this is.
    if (!store.floors.some((f) => f.id === LOBBY)) return;
    try {
      const res = await fetch(`/linear/board?floor=${encodeURIComponent(LOBBY)}`, { cache: 'no-store' });
      if (!res.ok) return;
      const next = (await res.json()) as LinearBoard;
      answered = true;
      // Sample cards (no Linear key on the office's machine) never go up.
      board = next.sample ? undefined : next;
      if (board) {
        drawBoard(face, board);
        wall.cover(face);
      }
      hang();
    } catch {
      // keep what the board shows
    }
  }

  store.on('floors', () => {
    if (!answered) void load();
  });
  window.setInterval(() => {
    if (!document.hidden) void load();
  }, pollMs);
  void load();

  return { summary: () => boardSummary(board), open: () => openBoard(board) };
}
