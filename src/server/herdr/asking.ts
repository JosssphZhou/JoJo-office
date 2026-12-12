// What a waiting employee is asking, worked out from the last lines of his pane: a permission
// (Claude's "Do you want to proceed?", Codex's "Would you like to run the following command?"), a
// choice between numbered options, or a plain question. Only the question itself comes out,
// with paths shortened and anything that looks like a key left out, because the banner shows it to
// everyone looking at the office.

import type { WorkerAsking } from '../../shared/protocol.js';

export interface Asked {
  kind: WorkerAsking;
  text: string;
}

/** How many of the pane's last non-blank lines are looked at. */
const WINDOW = 24;
/** A plain question has to be this close to the bottom to be the one he is waiting on. */
const NEAR = 12;
/** The most lines an option's description may take between it and the next option. */
const GAP = 3;
/** How far above the options a permission's question may be, for the lines the agent puts between them. */
const ABOVE = 6;

const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g;
const BOX = /[│┃┆┊╎║]/g;
const OPTION = /^[❯›>▶➤]?\s*\d{1,2}[.)]\s+\S/;
const MARK = /^[☐☒□■✔✓◯◉●○]\s/;
const ASKS = /^(do you want to|would you like to|do you trust|allow\b|claude needs your permission)/i;
const QUESTION = /[?？]["'”’)\]*_]*$/;
const MASK = '…';

/** The text with escape codes, control characters, markdown marks and the borders of a box taken off. */
function plain(line: string): string {
  return line.replace(ANSI, '').replace(BOX, ' ').replace(/[*_`]{1,3}/g, '').replace(/\s+/g, ' ').trim();
}

/** What may be shown of a sentence from a pane: keys and tokens masked, links cut to their host, paths to their last name. */
export function cleanAsk(text: string): string {
  const out = text
    .replace(/\b(bearer|basic)\s+[^\s'"]+/gi, `$1 ${MASK}`)
    .replace(/\b([\w-]*(?:key|token|secret|passw(?:or)?d|pwd|auth\w*|credential\w*))(\s*[=:]\s*)[^\s'"]+/gi, `$1$2${MASK}`)
    .replace(/\b(?:sk|pk|ghp|gho|github_pat|xox[a-z]|AKIA|AIza|eyJ)[\w-]{8,}/g, MASK)
    .replace(/\bhttps?:\/\/(?:[^\s/@'"]*@)?([^\s/?#'"]+)[^\s'"]*/gi, '$1')
    .replace(/(?:~|\.{1,2})?(?:\/[^\s/:'"`()<>]+){2,}\/?/g, (p) => p.replace(/\/$/, '').split('/').pop() ?? p)
    .replace(/\b(?=[A-Za-z_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_+=-]{24,}\b/g, MASK)
    .replace(/\s+/g, ' ')
    .trim();
  // Preserve the sanitized question for hover; the banner limits its visible preview in CSS.
  return out;
}

/** The last sentence of `line` that is a question (the whole line when it has no earlier sentence). */
function lastSentence(line: string): string {
  const parts = line.split(/(?<=[.!。！])\s+/);
  return parts[parts.length - 1] ?? line;
}

/** The command a tool is asking to run, from the lines under its header. */
function commandBelow(lines: readonly string[], from: number, until: number): string | undefined {
  for (let i = from; i < until; i++) {
    const l = lines[i].replace(/^\$\s*/, '');
    if (l && !/^(reason|why)\s*:/i.test(l)) return l;
  }
  return undefined;
}

function permission(lines: readonly string[], at: number): Asked {
  const sentence = lines[at].replace(QUESTION, '').trim();
  const doWhat = /^(?:do you want to|would you like to)\s+(.*)$/i.exec(sentence)?.[1] ?? '';
  const vague = !doWhat || /^(proceed|continue)$/i.test(doWhat);
  // Claude's box: "Bash command", then the command; Codex's: "run the following command", then "$ command".
  let header = at - 1;
  while (header >= 0 && header >= at - 10 && !/^[A-Z][A-Za-z ]{1,24} (command|file)$/.test(lines[header])) header--;
  if (header < at - 10) header = -1;
  if (vague && header >= 0) {
    const tool = lines[header].split(' ')[0];
    const cmd = commandBelow(lines, header + 1, at);
    return { kind: 'permission', text: cleanAsk(cmd ? `${tool}: ${cmd}` : tool) };
  }
  if (/following command/i.test(doWhat)) {
    const cmd = commandBelow(lines, at + 1, lines.length);
    if (cmd && !OPTION.test(cmd)) return { kind: 'permission', text: cleanAsk(`Command: ${cmd}`) };
  }
  return { kind: 'permission', text: cleanAsk(doWhat || sentence) };
}

/**
 * What the employee is asking, or undefined when the last lines don't say (a screen of work, a
 * status bar, an input box with nothing in it).
 */
export function askingOf(pane: string): Asked | undefined {
  const lines = pane.split('\n').map(plain).filter(Boolean).slice(-WINDOW);
  // The numbered options of a menu: the last of them, and the ones above it with at most a few lines (their descriptions) between.
  let last = lines.length - 1;
  while (last >= 0 && !OPTION.test(lines[last])) last--;
  let first = last;
  let count = last >= 0 ? 1 : 0;
  for (let i = last - 1; i >= 0 && first - i <= GAP + 1; i--) {
    if (!OPTION.test(lines[i])) continue;
    first = i;
    count++;
  }
  if (count >= 2 && lines.length - 1 - last <= 4) {
    let q = first - 1;
    while (q >= 0 && MARK.test(lines[q])) q--;
    if (q >= 0) {
      // Codex puts its reason and the command between the question and the options.
      for (let j = q; j >= 0 && j >= q - ABOVE; j--) if (ASKS.test(lines[j])) return permission(lines, j);
      const text = cleanAsk(lastSentence(lines[q]));
      if (text) return { kind: 'choice', text };
    }
  }
  const floor = Math.max(0, lines.length - NEAR);
  for (let i = lines.length - 1; i >= floor; i--) {
    const l = lines[i];
    // What he typed or the box he types in is not his question.
    if (/^[❯›>$#]/.test(l) || !QUESTION.test(l)) continue;
    if (ASKS.test(l)) return permission(lines, i);
    const text = cleanAsk(lastSentence(l));
    if (text) return { kind: 'question', text };
  }
  return undefined;
}
