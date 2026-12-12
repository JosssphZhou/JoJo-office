// A demo employee's terminal: lines of styled text that the demo writes itself (demo/script.ts), kept
// in both languages. No program runs behind it. The same lines become the frames a laptop in the
// office shows (the `screen` message) and what the page's terminal replays (`live.frame`).
import { FLAG_BOLD, FLAG_DIM, type Run } from '../../../shared/protocol/workers.js';
import type { LiveFrame } from '../../../shared/protocol/live-terminal.js';
import type { Lang } from '../lang.js';

export const TERM_COLS = 80;
export const TERM_ROWS = 24;
/** The most lines a terminal keeps: what scrolled off before that is gone. */
const KEPT = 240;

export type Tone = 'plain' | 'dim' | 'bold' | 'green' | 'red' | 'yellow' | 'blue' | 'cyan' | 'magenta' | 'orange';
/** A run of text in one tone. */
export type Seg = readonly [text: string, tone?: Tone];
export type Line = readonly Seg[];
/** A line in each language. Most are the same in both (a tool call, a test's summary). */
export interface TermLine {
  zh: Line;
  en: Line;
}

/** The SGR code and the 256-color palette index of each tone. */
const TONES: Record<Tone, { sgr: string; fg: number; flags: number }> = {
  plain: { sgr: '', fg: -1, flags: 0 },
  dim: { sgr: '2', fg: -1, flags: FLAG_DIM },
  bold: { sgr: '1', fg: -1, flags: FLAG_BOLD },
  green: { sgr: '32', fg: 2, flags: 0 },
  red: { sgr: '31', fg: 1, flags: 0 },
  yellow: { sgr: '33', fg: 3, flags: 0 },
  blue: { sgr: '34', fg: 4, flags: 0 },
  cyan: { sgr: '36', fg: 6, flags: 0 },
  magenta: { sgr: '35', fg: 5, flags: 0 },
  orange: { sgr: '38;5;209', fg: 209, flags: 0 },
};

/** How many columns a character takes: two for Chinese, Japanese and Korean and their full-width punctuation. */
const widthOf = (ch: string): number => (/[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]/.test(ch) ? 2 : 1);
export const textWidth = (text: string): number => [...text].reduce((n, ch) => n + widthOf(ch), 0);

/** `line` cut into as many lines as it takes to fit `cols` columns; the ones after the first start two columns in. */
export function wrap(line: Line, cols = TERM_COLS): Line[] {
  const out: Seg[][] = [[]];
  let used = 0;
  for (const [text, tone] of line) {
    let piece = '';
    for (const ch of text) {
      const w = widthOf(ch);
      if (used + w > cols) {
        if (piece) out[out.length - 1].push([piece, tone]);
        piece = '';
        out.push([['  ']]);
        used = 2;
      }
      piece += ch;
      used += w;
    }
    if (piece) out[out.length - 1].push([piece, tone]);
  }
  return out;
}

export const toAnsi = (line: Line): string => line.map(([text, tone = 'plain']) => (TONES[tone].sgr ? `\x1b[${TONES[tone].sgr}m${text}\x1b[0m` : text)).join('');

export const toRuns = (line: Line): Run[] => line.map(([text, tone = 'plain']): Run => [text, TONES[tone].fg, -1, TONES[tone].flags]);

export const toText = (line: Line): string => line.map(([text]) => text).join('');

/** What a `screen` message carries, without its type and its worker. */
export interface ScreenFrame {
  cols: number;
  rows: number;
  lines: Record<number, Run[]>;
  full: boolean;
  cursor: [number, number];
}

/** One employee's terminal, in both languages. */
export class DemoTerminal {
  private readonly lines: Record<Lang, Line[]> = { zh: [], en: [] };

  /** Adds a line at the bottom (wrapped to the terminal's width), and returns what was added in each language. */
  print(line: TermLine): Record<Lang, Line[]> {
    const added = { zh: wrap(line.zh), en: wrap(line.en) };
    for (const lang of ['zh', 'en'] as const) {
      this.lines[lang].push(...added[lang]);
      if (this.lines[lang].length > KEPT) this.lines[lang].splice(0, this.lines[lang].length - KEPT);
    }
    return added;
  }

  /** Starts over with an empty screen (a new task begins on a clean one). */
  clear() {
    this.lines.zh = [];
    this.lines.en = [];
  }

  /** The rows on screen now: the last ones, with a row left free at the bottom for the cursor. */
  private shown(lang: Lang): Line[] {
    return this.lines[lang].slice(-(TERM_ROWS - 1));
  }

  /** The whole screen, for a laptop in the office. */
  screen(lang: Lang): ScreenFrame {
    const shown = this.shown(lang);
    const lines: Record<number, Run[]> = {};
    for (let y = 0; y < TERM_ROWS; y++) lines[y] = y < shown.length ? toRuns(shown[y]) : [];
    return { cols: TERM_COLS, rows: TERM_ROWS, lines, full: true, cursor: [0, Math.min(TERM_ROWS - 1, shown.length)] };
  }

  /** How many lines have scrolled off above the screen: as far up as a reader can go. */
  above(lang: Lang): number {
    return Math.max(0, this.lines[lang].length - (TERM_ROWS - 1));
  }

  /** The whole screen, for a page that just opened the terminal, or one that scrolled: `away` lines up from the latest. */
  frame(lang: Lang, away = 0): LiveFrame {
    const all = this.lines[lang];
    const end = all.length - Math.min(Math.max(0, away), this.above(lang));
    const shown = all.slice(Math.max(0, end - (TERM_ROWS - 1)), end);
    return { data: `\x1b[H${shown.map(toAnsi).join('\r\n')}${shown.length ? '\r\n' : ''}`, cols: TERM_COLS, rows: TERM_ROWS, full: true };
  }

  /** Lines just printed, for a page that already has the terminal open. */
  static append(added: Line[]): LiveFrame {
    return { data: added.map((l) => `${toAnsi(l)}\r\n`).join(''), cols: TERM_COLS, rows: TERM_ROWS, full: false };
  }

  /** Its last lines as plain text, oldest first, blank ones left out (what a staff card lists). */
  tail(lang: Lang, n: number): string[] {
    return this.lines[lang].map(toText).filter((l) => l.trim()).slice(-n);
  }
}
