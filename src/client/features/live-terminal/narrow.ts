import type { IBufferCell, IBufferLine, Terminal } from '@xterm/xterm';
import { GHOSTTY_LOOK, TERM_FONT } from './theme';

/**
 * Portrait (features/portrait): a pane's 120-odd columns at the terminal's font fill a phone-shaped window about four
 * times over. Its prose is wrapped to the pane's width, but what is happening now (a question and its choices, a command
 * and its output, the newest lines) mostly isn't. So in a portrait window the terminal is narrowed to the columns the
 * newest text takes (`usedColumns`), and its font grows to fill the window with them (fit.ts `fitColumns`, view.ts),
 * from NARROW.min up to the terminal's own size, settling rather than following every frame (`Settle`). What a wider
 * row has past them is cut at the window's edge, under a fade, and scrolls into view sideways. A square or wider window
 * never narrows. The rules are the design lead's (handoffs/竖屏里的终端/设计/方案.md, section 2).
 */
export const NARROW = {
  /** The smallest the font goes. */
  min: 14,
  /** The newest rows of text whose width counts, above the input box and the status lines. */
  rows: 12,
  /** The fewest columns it narrows to, so a line or two of short output isn't blown up to the biggest font. */
  fewest: 40,
  /** A row of a single word at least this wide (a path, a link) doesn't count: it is no sentence. */
  word: 24,
  /** Text against the right edge, after at least this many blank cells, is a hint on the margin or the side of a box: it doesn't widen its row. */
  gap: 6,
  /** The font changes only by at least `step`: smaller at once, bigger once the bigger size has held for `holdMs` and at least `apartMs` after it last grew. */
  step: 2,
  holdMs: 2000,
  apartMs: 1500,
};

/**
 * A narrowed terminal's font: Sarasa Term SC for Latin as well as Chinese. SF Mono's cell is 0.62 of the font
 * size, so a Chinese character, as wide as the font is tall, leaves a fifth of its two cells empty and a line of
 * Chinese reads spaced out (theme.ts draws it so beside Ghostty). Sarasa's Latin is half a Chinese character: its
 * Chinese fills both cells, and a cell is a fifth narrower, so the same font shows a fifth more columns (at 14 in a
 * 540-wide window, 70 of them rather than 54). Only once Sarasa has loaded (font.ts): before, the cells would be
 * measured on whatever font comes next, which needn't be monospaced.
 */
export function narrowFont(narrow: boolean): string {
  // Once loaded it stays: the check itself can say otherwise for a moment while the window is resized.
  sarasa ||= document.fonts.check(`400 16px ${TERM_FONT}`, 'W中');
  return narrow && sarasa ? `${TERM_FONT}, "Sarasa Term SC", "PingFang SC", monospace` : GHOSTTY_LOOK.fontFamily!;
}
let sarasa = false;

/** Box-drawing lines and corners and ASCII rules: a row of nothing else is a divider, drawn across the whole pane whatever its text. */
const RULE = new Set([...'─━═╌╍┄┅┈┉╴╶╸╺-_=~╭╮╰╯┌┐└┘┏┓┗┛╔╗╚╝']);
/** A choice in a question or a permission box (server/herdr/asking.ts): its marked line starts like Codex's input box. */
const CHOICE = /^[❯›>▶➤]?\s*\d{1,2}[.)]\s+\S/;

/**
 * A row's runs of text, each from its first cell to just past its last (a wide character counting its two cells),
 * whatever the background; none for a blank row or a divider.
 */
function runsOf(line: IBufferLine, cols: number, cell?: IBufferCell): [number, number][] {
  const runs: [number, number][] = [];
  let rule = true;
  for (let x = 0; x < cols; x++) {
    const c = line.getCell(x, cell);
    if (!c) break;
    const w = c.getWidth();
    // The second cell of a wide character, which the first already counted.
    if (!w) continue;
    const ch = c.getChars();
    if (!ch || ch === ' ') continue;
    if (!RULE.has(ch)) rule = false;
    const last = runs[runs.length - 1];
    if (last && last[1] === x) last[1] = x + w;
    else runs.push([x, x + w]);
  }
  return rule ? [] : runs;
}

/**
 * How many of a row's columns its text takes: up to its last character that isn't a space. A divider takes none,
 * and neither does text against the right edge set apart from the rest by NARROW.gap blank cells.
 */
export function rowWidth(line: IBufferLine, cols: number, cell?: IBufferCell): number {
  // Fused back together across fewer than `gap` blank cells: only a wide gap sets text apart.
  const parts: [number, number][] = [];
  for (const run of runsOf(line, cols, cell)) {
    const prev = parts[parts.length - 1];
    if (prev && run[0] - prev[1] < NARROW.gap) prev[1] = run[1];
    else parts.push([...run]);
  }
  if (!parts.length) return 0;
  // Alone on its row it is a hint only from the right half on (indented text can reach the edge too).
  const edge = parts[parts.length - 1];
  if (edge[1] >= cols - 2 && (parts.length > 1 || edge[0] >= cols / 2)) parts.pop();
  return parts.length ? parts[parts.length - 1][1] : 0;
}

/** The keys line under a question Codex is asking, where its input box would be. */
const QUESTION_KEYS = /enter to submit|tab to add notes/i;

/**
 * Where the input box and the status lines under it start, which aren't what is happening: while Codex asks, from
 * the keys line under its question; otherwise from its `›` prompt in the last few rows (not a question's marked
 * choice, nor something you said further up); Claude Code's from the line above its prompt (the second-last of its
 * full-width lines); for anything else, the last three rows.
 */
function footer(texts: string[], cols: number): number {
  for (let y = texts.length - 1; y >= Math.max(0, texts.length - 4); y--) if (QUESTION_KEYS.test(texts[y])) return y;
  for (let y = texts.length - 1; y >= Math.max(0, texts.length - 6); y--) if (texts[y].startsWith('› ') && !CHOICE.test(texts[y])) return y;
  const lines = texts.flatMap((t, y) => (t.length >= cols * 0.8 && /^─+$/.test(t) ? [y] : []));
  if (lines.length >= 2) return lines[lines.length - 2];
  return Math.max(0, texts.length - 3);
}

/** What the screen's text takes, for the font to follow (`used`), and the widest row's end, for the fade over what is cut (`widest`). */
export interface Used { used: number; widest: number }

/**
 * The columns the newest text takes: the widest of the NARROW.rows newest rows above the input box, leaving out
 * dividers and lone words, at least NARROW.fewest; while it is typed into, up to the cursor too. While a question or
 * a permission box is up, only it counts: its choices, the question above them, and what is under them.
 */
export function usedColumns(term: Terminal, typing: boolean): Used {
  const buf = term.buffer.active, cell = buf.getNullCell();
  const lines = Array.from({ length: term.rows }, (_, y) => buf.getLine(buf.viewportY + y));
  const texts = lines.map(l => l?.translateToString(true).trimEnd() ?? '');
  const bottom = footer(texts, term.cols);
  // The first choice of a list among the newest rows (a question's, a permission box's: the box's sides left off).
  let top = 0;
  for (let y = bottom - 1, seen = 0; y >= 0 && seen < NARROW.rows; y--) {
    if (!texts[y].trim()) continue;
    seen++;
    if (CHOICE.test(texts[y].replace(/^[\s│┃║]+/, ''))) top = Math.max(0, y - 2);
  }
  let used = 0, widest = 0, counted = 0;
  for (let y = bottom - 1; y >= top && counted < NARROW.rows; y--) {
    const line = lines[y];
    const runs = line ? runsOf(line, term.cols, cell) : [];
    if (!runs.length) continue;
    counted++;
    const word = texts[y].trim();
    if (!/\s/.test(word) && runs[runs.length - 1][1] - runs[0][0] >= NARROW.word) continue;
    used = Math.max(used, rowWidth(line!, term.cols, cell));
  }
  for (const line of lines) {
    const runs = line ? runsOf(line, term.cols, cell) : [];
    if (runs.length) widest = Math.max(widest, runs[runs.length - 1][1]);
  }
  if (typing) used = Math.max(used, buf.cursorX + 1);
  return { used: Math.min(term.cols, Math.max(NARROW.fewest, used)), widest };
}

/**
 * The font a narrowed terminal is drawn at, settling on the one it is asked for: only a change of NARROW.step or more;
 * a smaller one at once, so no text that was showing is cut; a bigger one once the same size has been asked for
 * NARROW.holdMs, and NARROW.apartMs after the last time it grew, so a row that comes and goes doesn't set the font
 * going in and out.
 */
export class Settle {
  size: number | undefined;
  /** The bigger size it is waiting on, and since when (0: none). */
  private to = 0;
  private since = 0;
  private grew = -Infinity;

  get waiting(): boolean { return this.since > 0; }

  want(size: number, now: number): number {
    if (this.size === undefined || size <= this.size - NARROW.step) {
      this.size = size; this.since = 0;
    } else if (size < this.size + NARROW.step) {
      this.since = 0;
    } else if (size !== this.to || !this.since) {
      this.to = size; this.since = now;
    } else if (now - this.since >= NARROW.holdMs && now - this.grew >= NARROW.apartMs) {
      this.size = size; this.since = 0; this.grew = now;
    }
    return this.size;
  }

  reset() { this.size = undefined; this.since = 0; }
}
