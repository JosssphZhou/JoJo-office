// What the meeting room reads out of a task folder's file names and the top of its review reports
// (see meeting-room.ts). Pure: no file is opened here.
//
// A dispatcher's task folder holds a review's files side by side: `审查任务书-办公室汉化-第1轮.md` is the
// brief a reviewer was sent, `审查报告-办公室汉化-第1轮.md` the report it wrote, `退修任务书-办公室汉化-第1轮.md`
// what the developer was sent back with. What is left of a name once its kind and its round are taken off
// (`办公室汉化`) is the item under review: a folder with several items has a review of each.

import type { ReviewVerdict } from '../../shared/meeting-room.js';

export type TaskFileKind = 'brief' | 'report' | 'rework' | 'handoff' | 'task';

export interface TaskFile {
  kind: TaskFileKind;
  /** The item it is about ('' when the folder has just the one). */
  key: string;
  /** The round, from 1: `第2轮` in the name, else 1. */
  round: number;
}

/** Each kind's names start with one of these (the longer first: `退修结论` is the developer's answer, not a brief). */
const PREFIXES: [string, TaskFileKind | null][] = [
  ['独立审查任务书', 'brief'],
  ['审查任务书', 'brief'],
  ['审查报告', 'report'],
  ['审查结论', 'report'],
  ['退修结论', null],
  ['退修任务书', 'rework'],
  ['退修说明', 'rework'],
  ['退修', 'rework'],
  ['交回', 'handoff'],
];
const ROUND = /第\s*(\d{1,2})\s*轮/;
const EDGES = /^[\s\-_·:：]+|[\s\-_·:：]+$/g;

/** What a file in a task folder is, by its name; undefined when it isn't markdown. A name with none of the prefixes is a task brief. */
export function taskFile(name: string): TaskFile | undefined {
  if (!name.endsWith('.md')) return undefined;
  const base = name.slice(0, -3).normalize('NFC');
  const hit = PREFIXES.find(([p]) => base.startsWith(p));
  if (!hit) return { kind: 'task', key: base.replace(/^(开发|续接)?任务书/, '').replace(EDGES, ''), round: 1 };
  const [prefix, kind] = hit;
  if (!kind) return undefined;
  let rest = base.slice(prefix.length);
  if (kind === 'handoff') return { kind, key: rest.replace(EDGES, ''), round: 1 };
  let round = 1;
  const m = ROUND.exec(rest);
  if (m) {
    round = Number(m[1]);
    rest = rest.slice(0, m.index) + rest.slice(m.index + m[0].length);
  }
  let key = rest.replace(EDGES, '');
  // `退修任务书-2.md`, `退修1.md`: a bare small number after 退修 is the round, not an item.
  if (kind === 'rework' && !m && /^\d$/.test(key)) {
    round = Number(key);
    key = '';
  }
  return { kind, key, round: Math.max(1, round) };
}

/** A line without its markdown: the emphasis and code marks, and a heading's or a quote's lead. An underscore stays: it is in file names more often than it is emphasis. */
const clean = (line: string): string => line.replace(/[*`]/g, '').replace(/^[#>\s]+/, '').trim();

/** The verdict words, each with what it means. In a line the one that comes first counts, so `不通过` wins over the `通过` inside it and `通过，无阻塞问题` is a pass. */
const WORDS: [RegExp, ReviewVerdict][] = [
  [/不通过|未通过|FAIL|有挡路|有阻塞/i, 'fail'],
  [/BLOCKED|阻塞/i, 'blocked'],
  [/通过|PASS/i, 'pass'],
];

function firstVerdict(text: string): ReviewVerdict | undefined {
  let best: { at: number; verdict: ReviewVerdict } | undefined;
  for (const [re, verdict] of WORDS) {
    const m = re.exec(text);
    if (m && (!best || m.index < best.at)) best = { at: m.index, verdict };
  }
  return best?.verdict;
}

/**
 * What a review report concluded, from its first ten lines of text: the line that says 结论 (or 总状态),
 * else a first line that is only the verdict (`通过`, `有挡路问题 2 个`), else one of its first lines that
 * gives a verdict straight after a colon (`完整任务：FAIL / 不通过`). Undefined when none does: the room then
 * shows that a report is in, and no verdict.
 */
export function verdictOf(report: string): ReviewVerdict | undefined {
  const lines = report.split('\n').map(clean).filter(Boolean).slice(0, 10);
  for (const line of lines) {
    const m = /结论|总状态|Verdict/i.exec(line);
    if (!m) continue;
    const v = firstVerdict(line.slice(m.index + m[0].length));
    if (v) return v;
  }
  const first = lines[0] ?? '';
  if (first.length <= 24) {
    const v = firstVerdict(first);
    if (v) return v;
  }
  for (const line of lines.slice(0, 5)) {
    const m = /[：:]\s*(不通过|未通过|通过|阻塞|FAIL|PASS|BLOCKED)/i.exec(line);
    if (m) return firstVerdict(m[1]);
  }
  return undefined;
}

/** A heading that lists what blocks delivery, and, where a report has none, its findings against the task (`## Spec：不通过`). */
const BLOCKING = /阻塞问题|挡路|阻止交付/;
const SPEC = /^Spec/i;
/** An item that isn't a blocking problem: `Standards：无`, `建议：…`, `非阻断`. */
const NOT_ONE = /^(无|没有|none|暂无)\b|[：:]\s*(无|没有|0\s*项)[。.]?$|^(建议|优化)|非阻断|不阻止/i;
/** What a report puts in front of a problem: `【Spec，验收条件未达成】`, `S1：`, `确定缺陷：`, `挡路｜`. */
const LABEL = /^(【[^】]*】|[A-Z]\d+\s*[：:]|(阻止交付|确定缺陷|确定未实现|验收条件未达成|未完成|挡路)[^：:｜|]{0,10}[：:｜|])\s*/;

function itemsUnder(lines: readonly string[], starts: (heading: string) => boolean, most: number, clip: number): { issues: string[]; count: number } {
  const issues: string[] = [];
  let count = 0;
  let level = 0;
  /** Whether this section's problems are its numbered sub-headings (`### 1. …`, `### S1：…`) or its list items: whichever comes first, so the details listed under a sub-heading aren't counted as problems too. */
  let by: 'heading' | 'list' | undefined;
  for (const raw of lines) {
    const line = raw.trim();
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    let item: string | undefined;
    if (heading) {
      const depth = heading[1].length;
      if (!level || depth <= level) {
        level = starts(clean(heading[2])) ? depth : 0;
        by = undefined;
        continue;
      }
      // A sub-heading that names no problem (`### 必须修复`) only groups the ones under it.
      if (by === 'list' || !/^(\d{1,2}[.、)]|[A-Z]\d+\s*[：:])/.test(heading[2])) continue;
      by = 'heading';
      item = heading[2].replace(/^\d{1,2}[.、)]\s*/, '');
    } else if (level && by !== 'heading' && !/^\s/.test(raw)) {
      item = /^\d{1,2}[.、)]\s*(.+)$/.exec(line)?.[1] ?? /^[-*]\s+(\*\*.+)$/.exec(line)?.[1];
      if (item) by = 'list';
    }
    if (!item) continue;
    // A problem said in bold at the front of its item is the whole of it, unless the bold only labels what
    // follows a colon (`**挡路｜固件**：停止追踪后…`); with no bold, the item's first sentence.
    const bold = /^\*\*(.+?)\*\*\s*(?:[：:]\s*(.+))?/.exec(item);
    let text = clean(bold ? (bold[2] ?? bold[1]) : item);
    for (let i = 0; i < 2; i++) text = text.replace(LABEL, '');
    text = text.split(/[。；;]|\.\s/)[0].trim();
    if (!text || NOT_ONE.test(text)) continue;
    count++;
    if (issues.length < most) issues.push(text.length > clip ? `${text.slice(0, clip - 1)}…` : text);
  }
  return { issues, count };
}

/**
 * The first few problems a report says block delivery, each in a line: the numbered items (or the
 * sub-headings) under a heading like `## 阻塞问题`, else the numbered findings under `## Spec`.
 */
export function blockingIssues(report: string, most = 3, clip = 64): { issues: string[]; count: number } {
  const lines = report.split('\n');
  const listed = itemsUnder(lines, (h) => BLOCKING.test(h) && !/^(前一轮|上一轮)/.test(h), most, clip);
  return listed.count ? listed : itemsUnder(lines, (h) => SPEC.test(h), most, clip);
}

/** A trailing bracket that only says which round, which commits or which branch: `（第 2 轮，代码审查）`, `（9b625fc31 → af8f28cbc）`, `（feat/office-zh）`. */
const TAIL = /\s*[（(]([^（）()]*(轮|→|->|分支|审查|main|origin|[0-9a-f]{7})[^（）()]*|\s*(feat|fix|chore|docs|refactor|test|perf|integrate)\/[\w./-]+\s*)[）)]\s*$/i;

/**
 * What a review is of, from its brief's first heading: `# 审查任务书（第 1 轮）：#1202 打码后…（origin/main → 3e03bc7ca）`
 * gives `#1202 打码后…`. Undefined when the heading is only about the review itself.
 */
export function briefTitle(brief: string): string | undefined {
  const first = brief.split('\n').map((l) => l.trim()).find(Boolean);
  if (!first?.startsWith('#')) return undefined;
  let title = clean(first)
    .replace(/^(独立)?(只读)?(代码)?审查(任务书)?\s*([（(][^（）()]*[）)])?\s*[：:]\s*/, '')
    .replace(/^第\s*\d+\s*轮[^：:]{0,12}[：:]\s*/, '');
  for (let i = 0; i < 3 && TAIL.test(title); i++) title = title.replace(TAIL, '');
  title = title.trim();
  return title && !/^(独立)?(只读)?(代码)?审查(任务书)?$/.test(title) ? title : undefined;
}

/** The task files a brief names in its text (`开发按 \`开发任务书-办公室汉化.md\` 交付`): whoever was sent one of them is the developer under review. */
export function namedBriefs(brief: string): string[] {
  const out = new Set<string>();
  for (const m of brief.matchAll(/[^\s`'"“”‘’/\\（()）、，,：:]*任务书[^\s`'"“”‘’/\\（()）、，,：:]*\.md/g)) {
    const f = taskFile(m[0]);
    if (f && (f.kind === 'task' || f.kind === 'rework')) out.add(m[0].normalize('NFC'));
  }
  return [...out];
}
