import type { Terminal } from '@xterm/xterm';
import { CELL_HEIGHT, FONT_SIZE, MAX_FONT_SIZE, MIN_FONT_SIZE } from './theme';

/** A character's box at `size`, measured the way xterm measures it (a run of W in a span, line-height normal). */
function charBox(term: Terminal, size: number): { width: number; height: number } {
  const probe = document.createElement('span');
  probe.style.cssText = `position:absolute;top:-9999px;left:-9999px;white-space:pre;line-height:normal;font-kerning:none;font-family:${term.options.fontFamily};font-size:${size}px`;
  probe.textContent = 'W'.repeat(32);
  document.body.append(probe);
  const at = probe.getBoundingClientRect();
  probe.remove();
  return { width: at.width / 32, height: at.height };
}

/**
 * A character's height as xterm measures it, which the line height multiplies (a canvas's font box, without
 * the font's line gap that `charBox` counts and Ghostty puts into the cell).
 */
let canvas: CanvasRenderingContext2D | null | undefined;
function xtermCharHeight(term: Terminal, size: number): number {
  canvas ??= document.createElement('canvas').getContext('2d');
  if (!canvas) return charBox(term, size).height;
  canvas.font = `${size}px ${term.options.fontFamily}`;
  const m = canvas.measureText('W');
  return m.fontBoundingBoxAscent + m.fontBoundingBoxDescent || charBox(term, size).height;
}

/**
 * Ghostty's grid for the font at `size`, and how to lay the terminal on it (`apply`). Ghostty rounds a cell's width up to whole device pixels and makes
 * it `adjust-cell-height` taller, rounded (SF Mono at 15 on a Retina screen: 19 × 40 device pixels).
 * The GPU renderer (`gpu`) cuts the character's width down to whole device pixels and adds whole device
 * pixels of letter spacing, so the spacing makes up the difference. The page's own renderer keeps the
 * fraction, so there the font is scaled by the sliver it takes to land on that width. The line height
 * is set to land on that height in both.
 */
function ghosttyGrid(term: Terminal, size: number, gpu: boolean): Grid {
  const dpr = window.devicePixelRatio || 1;
  const base = charBox(term, size);
  if (!base.width || !base.height) return { width: 0, height: 0, size, apply() {} };
  const cellWidth = Math.ceil(base.width * dpr - 0.01);
  const cellHeight = Math.round(Math.ceil(base.height * dpr - 0.01) * CELL_HEIGHT);
  const font = gpu ? size : size * cellWidth / (base.width * dpr);
  const charHeight = Math.ceil(xtermCharHeight(term, font) * dpr);
  return {
    width: Math.ceil(term.cols * cellWidth / dpr), height: Math.ceil(term.rows * cellHeight / dpr), size,
    apply() {
      term.options.fontSize = font;
      term.options.letterSpacing = gpu ? cellWidth - Math.floor(base.width * dpr) : 0;
      term.options.lineHeight = (cellHeight + 0.5) / charHeight;
    },
  };
}

/** The whole pane laid out at one size: how big it is drawn, and what puts the terminal on that grid. */
interface Grid { width: number; height: number; size: number; apply(): void }

/**
 * The font the pane is drawn at. The pane always keeps its own columns and rows (it is herdr's, not ours
 * to resize); what gives is the font. Unless the reader zoomed with ⌘= ⌘-, a pane's terminal (`rowsScroll`)
 * is drawn at `base`, the same in every window, and its rows scroll; only a box narrower than its columns
 * shrinks it, to `min`. The boss's herdr is the largest at which the whole of it fits in `room`, up to
 * MAX_FONT_SIZE, shrinking to `min` when it is too big. Past that, or at a zoomed size, the box scrolls and
 * opens on the pane's bottom left, where the prompt and the newest output are.
 */
export function fitFont(term: Terminal, room: { width: number; height: number }, wanted: number | undefined, gpu: boolean, base = FONT_SIZE, min = MIN_FONT_SIZE, rowsScroll = false): { width: number; height: number; size: number } {
  // The grid is worked out, not read back: xterm redraws at the new size a frame later.
  const done = (grid: Grid) => { grid.apply(); return { width: grid.width, height: grid.height, size: grid.size }; };
  if (wanted !== undefined) return done(ghosttyGrid(term, wanted, gpu));
  const largest = (fits: (g: Grid) => boolean, guess: (g: Grid) => number) => {
    // Guessed from the grid at `base` (it grows with the font), then stepped to the size that rounding to device pixels lands on.
    const at = ghosttyGrid(term, base, gpu);
    if (!at.width || !at.height) return at;
    let grid = ghosttyGrid(term, Math.max(min, Math.min(MAX_FONT_SIZE, Math.floor(base * guess(at)))), gpu);
    while (grid.size > min && !fits(grid)) grid = ghosttyGrid(term, grid.size - 1, gpu);
    for (let up = grid.size + 1; up <= MAX_FONT_SIZE; up++) {
      const next = ghosttyGrid(term, up, gpu);
      if (!fits(next)) break;
      grid = next;
    }
    return grid;
  };
  if (rowsScroll) return done(largest(g => g.width <= room.width && g.size <= base, g => Math.min(1, room.width / g.width)));
  return done(largest(g => g.width <= room.width && g.height <= room.height, g => Math.min(room.width / g.width, room.height / g.height)));
}

/** How wide the whole pane is drawn at `size` (a terminal's window widens to it, frame.ts, so its lines are never cut or its font shrunk). */
export const paneWidth = (term: Terminal, size: number, gpu: boolean): number => ghosttyGrid(term, size, gpu).width;

/** A cell's width in device pixels at `size`, as `ghosttyGrid` rounds it, for each font and screen it has been measured on. */
const cells = new Map<string, number>();
const cellWidth = (term: Terminal, size: number): number => {
  const dpr = window.devicePixelRatio || 1;
  const key = `${term.options.fontFamily}|${size}|${dpr}`;
  let w = cells.get(key);
  if (w === undefined) {
    const base = charBox(term, size).width;
    w = base ? Math.ceil(base * dpr - 0.01) : 0;
    if (w) cells.set(key, w);
  }
  return w;
};

/**
 * The largest size from `max` down to `min` at which `cols` of the pane's columns fit across `width`, on Ghostty's grid
 * as `ghosttyGrid` lays it (a portrait window's terminal, narrowed to the columns its text takes: narrow.ts).
 */
export function fitColumns(term: Terminal, width: number, cols: number, min: number, max: number): number {
  const dpr = window.devicePixelRatio || 1;
  for (let size = max; size > min; size--) {
    const w = cellWidth(term, size);
    if (w && Math.ceil(cols * w / dpr) <= width) return size;
  }
  return min;
}

/** How many of the pane's columns fit across `width` at `size` (what a narrowed terminal shows of a row: view.ts). */
export const columnsAt = (term: Terminal, width: number, size: number): number => {
  const w = cellWidth(term, size);
  return w ? Math.floor(width * (window.devicePixelRatio || 1) / w) : term.cols;
};

/** ⌘= ⌘-, as Ghostty steps its font, from the size it is drawn at (⌘0 goes back to fitting it, view.ts). */
export const zoomed = (size: number, how: 'bigger' | 'smaller') => Math.max(8, Math.min(MAX_FONT_SIZE, size + (how === 'bigger' ? 1 : -1)));
