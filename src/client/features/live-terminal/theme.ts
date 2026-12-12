// How the boss's Ghostty draws herdr (~/.config/ghostty/config): the orca-tango-dark colors, SF Mono with
// Sarasa Term SC for Chinese at its own size (font.ts), cells 10% taller, a blinking block cursor. The font
// is bigger than Ghostty's 15, to be read across a desk.
import type { ITerminalOptions } from '@xterm/xterm';

/** ~/.config/ghostty/themes/orca-tango-dark, color for color. */
export const ORCA_TANGO_DARK = {
  background: '#000000', foreground: '#d3d7cf', cursor: '#d3d7cf', cursorAccent: '#000000',
  selectionBackground: '#555753', selectionForeground: '#eeeeec',
  black: '#2e3436', red: '#cc0000', green: '#4e9a06', yellow: '#c4a000', blue: '#3465a4', magenta: '#75507b', cyan: '#06989a', white: '#d3d7cf',
  brightBlack: '#555753', brightRed: '#ef2929', brightGreen: '#8ae234', brightYellow: '#fce94f', brightBlue: '#729fcf', brightMagenta: '#ad7fa8', brightCyan: '#34e2e2', brightWhite: '#eeeeec',
};

/**
 * Every pane's terminal, the owl's card, an employee's and a laptop's alike: the size the office's terminal was
 * drawn at when it was set beside the boss's Ghostty and its Chinese matched (2026-10-04: a card on a 1440-wide
 * page, 26 device pixels a cell, 1.37 times Ghostty's 19 at `font-size = 15`). Smaller only when the page is
 * narrower than the pane's columns (fit.ts), never below 12, and never in a window sized by hand (frame.ts), whose lines
 * scroll sideways instead; the rows scroll.
 */
export const FONT_SIZE = 24;
export const MIN_FONT_SIZE = 12;
/** The biggest the boss's herdr is drawn to fill its window (features/bossoffice), and the biggest ⌘= goes. */
export const MAX_FONT_SIZE = 32;
/** `adjust-cell-height = 10%` (fit.ts lays the cells out on Ghostty's grid). */
export const CELL_HEIGHT = 1.1;

/** Ghostty's first font, for Latin, box drawing and symbols. */
export const LATIN_FONT = '"SF Mono"';
/**
 * Sarasa Term SC: the installed one, else the copy the office serves (view.css: Latin, symbols and
 * the 3,755 characters of GB2312 level 1). Latin falls to it without SF Mono; a rarer character, to PingFang.
 */
export const TERM_FONT = '"Lobby Term"';

export const GHOSTTY_LOOK: ITerminalOptions = {
  theme: ORCA_TANGO_DARK,
  fontFamily: `${LATIN_FONT}, ${TERM_FONT}, "Sarasa Term SC", "PingFang SC", monospace`,
  fontSize: FONT_SIZE,
  fontWeight: 'normal', fontWeightBold: 'bold',
  cursorStyle: 'block', cursorBlink: true, cursorInactiveStyle: 'outline',
  // xterm's own shapes for box, block and shade characters, edge to edge as Ghostty draws them (GPU renderer only).
  customGlyphs: true, rescaleOverlappingGlyphs: true,
  minimumContrastRatio: 1, drawBoldTextInBrightColors: false,
};
