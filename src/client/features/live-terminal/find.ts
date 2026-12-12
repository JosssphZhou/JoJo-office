import type { Terminal } from '@xterm/xterm';
import { findLine } from '../../../shared/search';
import { TERM_THEME } from '../../ui/termtheme';
import type { TerminalFind } from '../../ui/terminal';

/** How long a found line stays lit. */
const LIT_MS = 8000;

/**
 * How far up the pane has to scroll for the line a search found to be on its screen, a third of the way
 * down when the history reaches that far: 0 when it is already there, a number of lines when herdr keeps
 * history above the screen up to it, and undefined when it is beyond that (or the program scrolls for
 * itself and herdr keeps none).
 */
export function scrollPlan(find: TerminalFind, rows: number): number | undefined {
  if (find.fromEnd <= rows) return 0;
  const up = Math.min(find.fromEnd - Math.floor((rows * 2) / 3), find.above ?? 0);
  return find.fromEnd - up <= rows ? up : undefined;
}

/** Lights up the line on the screen holding `find.needle` that was `find.fromEnd - up` rows from the bottom, for a few seconds. False when no line on the screen holds it. */
export function highlight(term: Terminal, find: TerminalFind, up: number): (() => void) | undefined {
  const buf = term.buffer.active;
  const row = findLine(buf, find.needle, find.fromEnd - up);
  if (row === undefined) return undefined;
  let end = row;
  while (buf.getLine(end + 1)?.isWrapped) end++;
  const marker = term.registerMarker(row - (buf.baseY + buf.cursorY));
  if (!marker) return undefined;
  const lit = term.registerDecoration({ marker, width: term.cols, height: end - row + 1, backgroundColor: TERM_THEME.yellow, foregroundColor: TERM_THEME.background });
  const off = () => { clearTimeout(timer); lit?.dispose(); marker.dispose(); };
  const timer = setTimeout(off, LIT_MS);
  return off;
}
