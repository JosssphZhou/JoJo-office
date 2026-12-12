// The dispatcher machine's words and its memory, apart from the screen: what a model is called on a reel,
// which icon it gets, how a line is broken to fit a reel, and the last few dispatches the ticker lists.
import type { TaskDispatch } from '../../../shared/protocol';
import { modelName } from '../deliverables/logic';

/** What a reel says about a model: "Sonnet 5.5", "GPT-6 Astra", or the CLI's own name when no model is known. */
export function shortModel(id: string): string {
  const bare = id.slice(id.lastIndexOf('/') + 1).replace(/-(low|medium|high|xhigh|max)$/, '');
  if (!bare) return '?';
  const named = modelName(bare).replace(/^Claude (?=[A-Z])/, '');
  if (named !== bare) return named;
  if (/^codex/i.test(bare)) return 'Codex';
  return bare.replace(/^./, (c) => c.toUpperCase());
}

/** Which icon a model gets, by the company that makes it: 0 OpenAI, 1 Luna, 2 Anthropic, 3 Google, 4 xAI; -1 for one it has no icon for. */
export function iconOf(model: string): number {
  if (/luna/i.test(model)) return 1;
  if (/gpt|codex|openai|sol|astra/i.test(model)) return 0;
  if (/opus|claude|sonnet|fable|haiku/i.test(model)) return 2;
  if (/gemini/i.test(model)) return 3;
  if (/grok/i.test(model)) return 4;
  return -1;
}

export interface Entry {
  key?: string;
  target: string;
  model: string;
  project: string;
  task: string;
  ts: number;
  stage?: 'returned' | 'merged';
}

/** The ticker's rows: the newest dispatches first, a handed-back or merged one marked as such. */
export class History {
  readonly entries: Entry[] = [];
  constructor(private readonly max = 8) {}

  add(d: TaskDispatch): Entry {
    const entry: Entry = { key: d.key, target: d.target, model: d.model, project: d.project ?? '', task: d.task, ts: d.ts };
    this.entries.unshift(entry);
    this.entries.length = Math.min(this.entries.length, this.max);
    return entry;
  }

  /** The newest entry for `target` now stands at `stage`. */
  mark(target: string, stage: 'returned' | 'merged') {
    const e = this.entries.find((x) => x.target === target);
    if (e) e.stage = stage;
  }
}

/** The CLIs a dispatch names when no model is known: not a model, so a reel says the model wasn't reported. */
const AGENTS = /^(codex|codex-cli|claude|claude-code|pi|cursor|cursor-agent|opencode|gemini|gemini-cli|amp|droid)$/i;

/** Whether `model` is no model at all: empty, or only the name of the CLI the task went to. */
export const unknownModel = (model: string) => !model.trim() || AGENTS.test(model.slice(model.lastIndexOf('/') + 1).trim());

/**
 * The model a dispatch went to: its own, unless that is only the CLI's name, and then what the employee who took
 * it on says he runs (his staff details), if anything.
 */
export function modelOf(model: string, staff?: { actualModel?: string; requestedModel?: string }): string {
  if (!unknownModel(model)) return model;
  return staff?.actualModel || staff?.requestedModel || model;
}

/** The pieces a line may break between: Chinese words where the browser can tell them (so 积压 stays together), else characters; latin words (breaking after a hyphen); the spaces between. */
function tokensOf(text: string): string[] {
  const Seg = (Intl as unknown as { Segmenter?: new (l: string, o: { granularity: 'word' }) => { segment(t: string): Iterable<{ segment: string }> } }).Segmenter;
  const out: string[] = [];
  const latinOrSpace = /[^\s\-\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]+-?|-+|\s+/g;
  for (const piece of Seg ? [...new Seg('zh', { granularity: 'word' }).segment(text)].map((x) => x.segment) : (text.match(/[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]|[^\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]+/g) ?? [])) {
    if (/[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/.test(piece)) out.push(piece);
    else out.push(...(piece.match(latinOrSpace) ?? []));
  }
  // What the segmenter splits apart but reads as one (#158, v2.1) goes back together.
  const latin = (t: string | undefined) => !!t && !/\s|[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/.test(t);
  return out.reduce<string[]>((all, t) => {
    const prev = all[all.length - 1];
    if (latin(prev) && latin(t) && !prev.endsWith('-')) all[all.length - 1] = prev + t;
    else all.push(t);
    return all;
  }, []);
}

/** `text` broken into at most `maxLines` lines no wider than `width`, a Chinese word or a latin word at a time (a word wider than the line is cut, unless `cut` is false, and then there are no lines at all); the last line ends in an ellipsis if there was more. */
export function wrap(measure: (s: string) => number, text: string, width: number, maxLines: number, cut = true): string[] {
  const tokens = tokensOf(text);
  const lines: string[] = [];
  let line = '';
  for (let token of tokens) {
    if (!line && /^\s+$/.test(token)) continue;
    while (measure(line + token) > width) {
      if (line) {
        lines.push(line.trimEnd());
        line = '';
        token = token.trimStart();
        if (!token) break;
        continue;
      }
      // One word wider than the line: cut it where it fits, or give up if it may not be cut.
      if (!cut) return [];
      let n = token.length - 1;
      while (n > 1 && measure(token.slice(0, n)) > width) n--;
      lines.push(token.slice(0, n));
      token = token.slice(n);
    }
    line += token;
  }
  if (line.trim()) lines.push(line.trimEnd());
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  let last = kept[maxLines - 1];
  while (last.length > 1 && measure(last + '…') > width) last = last.slice(0, -1);
  kept[maxLines - 1] = last + '…';
  return kept;
}

/** `text` cut to fit `width` on one line, with an ellipsis if it was cut. */
export function fit(measure: (s: string) => number, text: string, width: number): string {
  return wrap(measure, text, width, 1)[0] ?? '';
}
