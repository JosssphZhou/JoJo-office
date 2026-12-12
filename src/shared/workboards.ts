// The three boards on the north wall while the office watches our own work (features.workBoards): what is
// waiting on the boss's decision, the tasks being worked on, and what went live last. The server reads them
// from the task folders and the deployed commits (server/workboards/); a visitor only ever gets demo
// boards (demoWorkBoards below, or the visitor server's own in visitor/demo/workboards.ts).
// Pure code both sides use.

/** One card on a board. */
export interface WorkCard {
  /** Names the card across reads: a task's folder, an item of the boss's list, a commit. */
  key: string;
  /** The line the card shows. */
  title: string;
  /** When it came up (ms since the epoch): asked, started, went live. */
  at: number;
  /** In progress: the employee on it, when one could be matched. */
  who?: { name: string; color: string };
  /** Went live: the in-progress card (its `key`) this came out of, which flies across to it. */
  from?: string;
}

export interface WorkBoards {
  decisions: WorkCard[];
  doing: WorkCard[];
  shipped: WorkCard[];
  /** Made-up cards: what a visitor sees. */
  demo?: true;
  readAt: number;
}

export const WORK_BOARD_KINDS = ['decisions', 'doing', 'shipped'] as const;
export type WorkBoardKind = (typeof WORK_BOARD_KINDS)[number];

/** How many cards a board holds. */
export const WORK_BOARD_LIMIT = 6;

/** The route the boards are read from, on the office and on the visitor server. */
export const WORK_BOARDS_PATH = '/workboards';

/** How often the page reads the boards again. */
export const WORK_BOARDS_POLL_MS = 10_000;

/** What went live, in a line: the commit's subject after its kind ("合并：", "fix: "), up to its first comma or semicolon, without what it says in brackets. */
export function shippedTitle(subject: string): string {
  const m = /^[^：:]{1,12}[：:]\s*(.+)$/.exec(subject.trim());
  const rest = (m ? m[1] : subject).trim();
  const first = rest.split(/[，；;]|,\s/)[0];
  return first.replace(/（[^）]*）|\([^)]*\)/g, '').replace(/\s+/g, ' ').trim() || first.trim() || rest;
}

/** The pairs of characters in a text, letters and digits only, for telling whether two titles name the same work. */
function pairs(text: string): Set<string> {
  const s = text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const out = new Set<string>();
  for (let i = 0; i + 1 < s.length; i++) out.add(s.slice(i, i + 2));
  return out;
}

/** How much of `task` the commit's title says, from 0 to 1: the share of the task name's character pairs found in it. */
export function overlap(task: string, title: string): number {
  const a = pairs(task);
  if (a.size < 2) return 0;
  const b = pairs(title);
  let hit = 0;
  for (const p of a) if (b.has(p)) hit++;
  return hit / a.size;
}

/** A commit counts as a task's going live when its title says at least this much of the task's name. */
export const SHIPPED_MATCH = 0.7;

/**
 * Which in-progress task each live commit came out of: the best match over SHIPPED_MATCH (against what `said`
 * gives for the commit, its card's title unless told otherwise) among the tasks started before it went live, each task at most once (the newest commit takes it). Keys are the commit's.
 */
export function shippedFrom(shipped: readonly WorkCard[], doing: readonly WorkCard[], said: (card: WorkCard) => string = (c) => c.title): Map<string, string> {
  const out = new Map<string, string>();
  const taken = new Set<string>();
  for (const s of [...shipped].sort((a, b) => b.at - a.at)) {
    let best: { key: string; score: number } | undefined;
    for (const d of doing) {
      if (taken.has(d.key) || d.at > s.at) continue;
      const score = overlap(d.title, said(s));
      if (score >= SHIPPED_MATCH && (!best || score > best.score)) best = { key: d.key, score };
    }
    if (best) {
      out.set(s.key, best.key);
      taken.add(best.key);
    }
  }
  return out;
}

const MIN = 60_000;
const DEMO: Record<'zh' | 'en', { decisions: string[]; doing: [string, string, string][]; shipped: string[] }> = {
  zh: {
    decisions: ['首页改版用方案 A 还是方案 B', '是否下周发布 1.2 版'],
    doing: [
      ['导出报表支持按月筛选', '小林', '#ef476f'],
      ['登录页适配深色模式', '阿杰', '#118ab2'],
      ['修复列表滚动时卡顿', '小雨', '#06d6a0'],
    ],
    shipped: ['搜索结果按相关度排序', '设置页加入快捷键说明', '上传大文件时显示进度'],
  },
  en: {
    decisions: ['Home page redesign: plan A or plan B', 'Ship version 1.2 next week'],
    doing: [
      ['Filter the report export by month', 'Lin', '#ef476f'],
      ['Dark mode for the sign-in page', 'Jay', '#118ab2'],
      ['Fix the list stuttering on scroll', 'Yu', '#06d6a0'],
    ],
    shipped: ['Search results sorted by relevance', 'Shortcut keys in the settings page', 'Progress bar for large uploads'],
  },
};

/** The boards a visitor of the real office sees: made up, the same every time but for their times. */
export function demoWorkBoards(lang: 'zh' | 'en', now: number): WorkBoards {
  const d = DEMO[lang];
  return {
    decisions: d.decisions.map((title, i) => ({ key: `demo-ask-${i}`, title, at: now - (i + 1) * 40 * MIN })),
    doing: d.doing.map(([title, name, color], i) => ({ key: `demo-doing-${i}`, title, at: now - (i + 1) * 25 * MIN, who: { name, color } })),
    shipped: d.shipped.map((title, i) => ({ key: `demo-shipped-${i}`, title, at: now - (i * 3 + 1) * 17 * MIN })),
    demo: true,
    readAt: now,
  };
}
