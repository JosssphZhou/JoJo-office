// The terminal's font, as the boss's Ghostty has it: SF Mono, then Sarasa Term SC for Chinese at its own
// size. Ghostty doesn't stretch a Chinese character to its two cells: it draws it as big as the font makes
// it, from the left of the first cell, and leaves the end of the second empty (measured against Ghostty
// 1.3, 2026-10-04). xterm draws a wide character the same way, so the page only has to load the fonts.
import { FONT_SIZE, LATIN_FONT, TERM_FONT } from './theme';

async function load() {
  await Promise.all(['400', '700'].map(weight => document.fonts.load(`${weight} ${FONT_SIZE}px ${LATIN_FONT}, ${TERM_FONT}`, 'W中')));
}

/**
 * The terminal's fonts, loaded before the first terminal opens: xterm measures its cells once, on opening,
 * and a cell measured on the fallback font leaves Chinese out of step with its grid. Given up on after a
 * moment (the terminal then opens on what there is).
 */
let loading: Promise<unknown> | undefined;
export const fontsReady = () => (loading ??= Promise.race([load(), new Promise(resolve => setTimeout(resolve, 1500))]).catch(() => undefined));
