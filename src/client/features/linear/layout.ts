// The pure parts of drawing the Linear board: cutting a title into lines that fit a card.

/** Width of a piece of text in the font it will be drawn in (the canvas's measureText). */
export type Measure = (text: string) => number;

/**
 * Cuts `text` into at most `maxLines` lines no wider than `maxWidth`, breaking between any two
 * characters (a Chinese title has no spaces to break at). The last line ends in … when text is left over.
 */
export function wrapLines(measure: Measure, text: string, maxWidth: number, maxLines: number): string[] {
  const chars = [...text.replace(/\s+/g, ' ').trim()];
  const lines: string[] = [];
  let line = '';
  let i = 0;
  for (; i < chars.length && lines.length < maxLines; i++) {
    const next = line + chars[i];
    if (line && measure(next) > maxWidth) {
      lines.push(line);
      line = chars[i] === ' ' ? '' : chars[i];
    } else line = next;
  }
  if (lines.length < maxLines && line) {
    lines.push(line);
    line = '';
    i = chars.length;
  }
  if (i < chars.length || line) {
    // Text is left over: the last line gives up characters until "…" fits.
    let last = lines.pop() ?? '';
    while (last && measure(last + '…') > maxWidth) last = [...last].slice(0, -1).join('');
    lines.push(last.trimEnd() + '…');
  }
  return lines;
}

/** "14:32" for a time in ms since the epoch. */
export function clock(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** Whether a URL is a page on linear.app, the only place a click on the board may open. */
export function isLinearUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && (u.hostname === 'linear.app' || u.hostname.endsWith('.linear.app'));
  } catch {
    return false;
  }
}
