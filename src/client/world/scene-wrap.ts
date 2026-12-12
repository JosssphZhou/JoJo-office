// Line breaking for text drawn on a canvas (sticky notes, task cards, signs): Chinese breaks between any two
// characters, English between words, a closing mark never starts a line, and what doesn't fit in the lines
// allowed ends in "…". `fitWrap` first tries the text one size smaller before it cuts. Pure: give it a way to
// measure a string at a size, and it works for any canvas font.

/** Marks that may not start a line: they stay on the end of the line before. */
const NO_START = new Set([...'，。、；：！？）」』》〉】〕…—,.;:!?)]}%ー々']);

/** CJK characters, kana and full-width marks: each one is a place a line may break. */
const CJK = /[\u2E80-\u9FFF\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFFEF\u3000-\u303F]/u;

export type Measure = (text: string) => number;

/** The text cut into the pieces a line may break between: a CJK character, a word, or a run of spaces. */
export function breakPieces(text: string): string[] {
  const pieces: string[] = [];
  let word = '';
  const flush = () => {
    if (word) pieces.push(word);
    word = '';
  };
  for (const ch of text) {
    if (/\s/.test(ch)) {
      flush();
      if (pieces.length && pieces[pieces.length - 1] !== ' ') pieces.push(' ');
    } else if (CJK.test(ch)) {
      flush();
      // A closing mark sticks to the character before it.
      if (NO_START.has(ch) && pieces.length && pieces[pieces.length - 1] !== ' ') pieces[pieces.length - 1] += ch;
      else pieces.push(ch);
    } else if (NO_START.has(ch) && !word && pieces.length && pieces[pieces.length - 1] !== ' ') pieces[pieces.length - 1] += ch;
    else word += ch;
  }
  flush();
  return pieces;
}

/** `text` broken into lines no wider than `maxW`, at most `maxLines` of them; `cut` says some of it didn't fit and the last line ends in "…". */
export function wrapLines(measure: Measure, text: string, maxW: number, maxLines: number): { lines: string[]; cut: boolean } {
  const lines: string[] = [];
  let line = '';
  const push = () => {
    lines.push(line.trimEnd());
    line = '';
  };
  for (const piece of breakPieces(text.trim())) {
    if (piece === ' ') {
      if (line) line += ' ';
      continue;
    }
    if (line && measure(line + piece) > maxW) push();
    // A word wider than a whole line is cut where it has to be.
    let rest = piece;
    while (measure(line + rest) > maxW && [...rest].length > 1) {
      const chars = [...rest];
      let n = chars.length - 1;
      while (n > 1 && measure(line + chars.slice(0, n).join('')) > maxW) n--;
      line += chars.slice(0, n).join('');
      push();
      rest = chars.slice(n).join('');
    }
    line += rest;
  }
  if (line.trim()) push();
  if (lines.length <= maxLines) return { lines, cut: false };
  const kept = lines.slice(0, maxLines);
  const chars = [...kept[maxLines - 1]];
  while (chars.length && measure(`${chars.join('').trimEnd()}…`) > maxW) chars.pop();
  kept[maxLines - 1] = `${chars.join('').replace(/[\s,.;:，。、；：-]+$/u, '')}…`;
  return { lines: kept, cut: true };
}

/**
 * The biggest size from `size` down to `minSize` (px, in `step`s) at which `text` fits in `maxLines` lines of
 * `maxW`, and its lines; at `minSize` it is cut with "…" if it still doesn't fit. `measureAt(px)` measures at a size.
 */
export function fitWrap(measureAt: (px: number) => Measure, text: string, maxW: number, maxLines: number, size: number, minSize = size, step = 2): { lines: string[]; size: number; cut: boolean } {
  for (let px = size; px > minSize; px -= step) {
    const got = wrapLines(measureAt(px), text, maxW, maxLines);
    if (!got.cut) return { ...got, size: px };
  }
  return { ...wrapLines(measureAt(minSize), text, maxW, maxLines), size: minSize };
}
