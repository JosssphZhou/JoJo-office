import type { WorkerNameSource } from './protocol/workers.js';

/** Shared bounds for overhead copy. Invalid/overlong input is rejected whole, never sliced. */
const placeholder = (s: string) => /^(?:员工[\d０-９一二三四五六七八九十百千万零〇]+|任务待补充)$/u.test(s);
export const shortLabel = (s: string | undefined): s is string => !!s && /^[㐀-鿿\d]{2,6}$/u.test(s) && !placeholder(s);
/** Only explicit role words count; model names and arbitrary English substrings do not. */
export function roleLabel(...sources: (string | undefined)[]): string | undefined {
  for (const source of sources) {
    if (!source) continue;
    if (/经理|(?:^|[-_.\s])manager(?:$|[-_.\s])/iu.test(source)) return '经理';
    if (/审查|审阅|(?:^|[-_.\s])review\d*(?:$|[-_.\s])/iu.test(source)) return '审查';
    if (/调研|(?:^|[-_.\s])research(?:$|[-_.\s])/iu.test(source)) return '调研';
    if (/开发|(?:^|[-_.\s])dev(?:$|[-_.\s])/iu.test(source)) return '开发';
  }
  return undefined;
}
export function taskPhrase(s: string | undefined): string | undefined {
  const text = s?.replace(/[\u00b7\u2022]/gu, ' ').replace(/\s+/gu, ' ').trim();
  return text && !placeholder(text) && !/^(?:读取并执行\s*)?(?:开发|审查)?任务书?$/u.test(text) && [...text].length <= 18 && /[㐀-鿿]/u.test(text) && !/[\/_.…]|agent-office|herdr/i.test(text) ? text : undefined;
}
/** The English source of each role word above, for the page's dictionary (src/client/i18n) to translate. */
export const ROLE_KEYS: Readonly<Record<string, string>> = { 经理: 'Manager', 审查: 'Review', 调研: 'Research', 开发: 'Dev' };
/** Model, program and tooling words never become an English name or task. */
const MACHINE = /\b(?:claude|opus|sonnet|haiku|fable|gpt|chatgpt|codex|gemini|grok|deepseek|qwen|llama|mistral|kimi|glm|opencode|cursor|herdr|agent-office)(?=\d|\b)|^(?:shell|bash|zsh|fish|node|π)$/iu;
/** Keep user-written Chinese tasks on English pages only when they contain no model or tooling words. */
export function englishTaskPhrase(s: string | undefined): string | undefined {
  const text = taskPhrase(s);
  return text && !MACHINE.test(text) ? text : undefined;
}
/** "Task a03", "Worker 2", "pane": a numbered stand-in, not a name or a task. */
const NUMBERED = /^(?:task|worker|employee|agent|pane|untitled|unnamed)(?:[\s#-]*[a-z]?\d+)?$/iu;
/** A pane title's `| workspace` tail is dropped first, as the server's title stand-ins do. */
const tidy = (s: string | undefined) => s?.split(/\s+[|｜]\s+/u)[0]?.replace(/[\u00b7\u2022]/gu, ' ').replace(/\s+/gu, ' ').trim();
/** For an English page: one or two words, or a short handle like `a03` or `mgr-1`. Never a workspace fallback, path, identifier with `_`, `/` or `.`, or hex pane id. */
export function englishName(s: string | undefined, source?: WorkerNameSource): string | undefined {
  if (source === 'workspace') return undefined;
  const t = tidy(s);
  if (!t || !/^[A-Za-z0-9][A-Za-z0-9-]*(?: [A-Za-z][A-Za-z0-9-]*)?$/u.test(t) || !/[A-Za-z]/u.test(t)) return undefined;
  if (t.length > (/[\d-]/u.test(t) ? 12 : 14) || /^[a-f0-9-]{8,}$/iu.test(t) || MACHINE.test(t) || NUMBERED.test(t)) return undefined;
  return t;
}
/** For an English page: a whole phrase of at most four words and 24 characters, shown as it is or not at all. */
export function englishTask(s: string | undefined): string | undefined {
  const t = tidy(s);
  if (!t || t.length > 24 || t.split(' ').length > 4 || !/^[A-Za-z0-9][A-Za-z0-9 '’#&+:,!?-]*$/u.test(t)) return undefined;
  return /[A-Za-z]{2}/u.test(t) && !MACHINE.test(t) && !NUMBERED.test(t) ? t : undefined;
}
