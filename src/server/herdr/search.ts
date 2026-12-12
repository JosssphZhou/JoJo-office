// The 🔎 search over herdr panes: the last lines of each pane on a floor, read with `herdr pane read`
// (which only reads), searched for the words and shown with secrets hidden.
import type { TerminalHit } from '../../shared/protocol.js';
import { searchKey, snippet } from '../../shared/search.js';
import { maskSecrets } from './secrets.js';

/** How many lines of a pane are read: its screen and the history above it. */
export const READ_LINES = 500;
/** A pane read this recently is searched as it was read, so typing a query doesn't read every pane on every key. */
const CACHE_MS = 4000;
const FORGET_MS = 60_000;
/** The most `herdr` processes running at once for one search. */
const PARALLEL = 6;
/** The most lines per pane a search answers with. */
const PER_PANE_HITS = 25;
/** A line longer than this is cut: it is a minified file or a binary dump, and it is the secret masks' worst case. */
const LINE_MAX = 2000;
/** The placeholder cells herdr draws an inline image with (a private-use character and its combining marks). */
const IMAGE_CELLS = /\u{10EEEE}\p{M}*/gu;
// eslint-disable-next-line no-control-regex
const CONTROLS = /[\x00-\x08\x0b-\x1f\x7f]/g;

export interface PaneRef { workerId: string; paneId: string }
interface Pane { lines: string[]; above: number }
type Read = (args: string[]) => Promise<string>;

/** The lines of a pane's output as the search keeps them: no control characters, secrets hidden. */
export function paneLines(output: string): string[] {
  const lines = output.replace(IMAGE_CELLS, '').replace(CONTROLS, '').slice(-READ_LINES * 400).split(/\r?\n/).map((l) => l.slice(0, LINE_MAX));
  if (lines.length && !lines[lines.length - 1]) lines.pop();
  // The whole text at once, so a private key that spans lines is hidden as one.
  return maskSecrets(lines.join('\n')).split('\n');
}

/** How many lines of history herdr keeps above a pane's screen, out of `herdr pane get`. A program that scrolls for itself (Claude Code, Codex) keeps none there. */
export function historyAbove(get: string): number {
  try {
    const above = JSON.parse(get)?.result?.pane?.scroll?.max_offset_from_bottom;
    return Number.isInteger(above) && above > 0 ? above : 0;
  } catch { return 0; }
}

export class PaneSearch {
  private cache = new Map<string, { at: number; pane: Promise<Pane> }>();

  constructor(private read: Read, private now: () => number = Date.now) {}

  private pane(paneId: string): Promise<Pane> {
    const at = this.now();
    const have = this.cache.get(paneId);
    if (have && at - have.at < CACHE_MS) return have.pane;
    const pane = Promise.all([
      this.read(['pane', 'read', paneId, '--source', 'recent', '--lines', String(READ_LINES)]).then(paneLines, () => []),
      this.read(['pane', 'get', paneId]).then(historyAbove, () => 0),
    ]).then(([lines, above]) => ({ lines, above }));
    this.cache.set(paneId, { at, pane });
    for (const [id, c] of this.cache) if (at - c.at > FORGET_MS) this.cache.delete(id);
    return pane;
  }

  /** The lines of these panes holding `needle` (a searchKey), newest first in each, a distinct line once. */
  async search(panes: PaneRef[], needle: string): Promise<{ hits: TerminalHit[]; more: boolean }> {
    const read: Pane[] = new Array(panes.length);
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(PARALLEL, panes.length) }, async () => {
      for (let i = next++; i < panes.length; i = next++) read[i] = await this.pane(panes[i].paneId);
    }));
    const hits: TerminalHit[] = [];
    let more = false;
    panes.forEach(({ workerId }, p) => {
      const { lines, above } = read[p];
      const seen = new Set<string>();
      let found = 0;
      for (let row = lines.length - 1; row >= 0; row--) {
        const key = searchKey(lines[row]);
        // A TUI redraws the same line over and over (a status bar, a prompt box): show it once.
        if (!key.includes(needle) || seen.has(key)) continue;
        if (found === PER_PANE_HITS) { more = true; break; }
        seen.add(key);
        found++;
        hits.push({ workerId, text: snippet(lines[row], needle), row, rows: lines.length, above });
      }
    });
    return { hits, more };
  }
}
