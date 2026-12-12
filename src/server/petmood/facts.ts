import type { PetPlace, PetTrigger } from '../../shared/petmood.js';

// What the office looks like to a pet's JEV: a few counts and times, worded in a short summary.
// It holds no names and no paths: JEV picks a kind of place, and the office works out whose desk that is.

/** The last ten minutes, which is as far back as "just now" goes. */
export const RECENT_MS = 10 * 60_000;
/** A worker's wait for an answer that counts as long. */
export const LONG_WAIT_MS = 5 * 60_000;
/** Nobody on the floor for this long: the boss is away. */
export const AWAY_MS = 30 * 60_000;
/** Nobody working for this long: it's quiet. */
export const QUIET_MS = 30 * 60_000;

export type EventKind = 'returned' | 'merged' | 'tests_failed';

/** Things that happened lately, kept for RECENT_MS. */
export class EventLog {
  private events: { kind: EventKind; at: number }[] = [];

  note(kind: EventKind, at = Date.now()) {
    this.events.push({ kind, at });
    this.prune(at);
  }

  count(kind: EventKind, now = Date.now()): number {
    this.prune(now);
    return this.events.filter((e) => e.kind === kind).length;
  }

  private prune(now: number) {
    this.events = this.events.filter((e) => now - e.at <= RECENT_MS);
  }
}

export interface OfficeFacts {
  now: number;
  hour: number;
  weekday: number;
  workers: number;
  working: number;
  /** Waiting on an answer nobody has given. */
  waiting: number;
  longestWaitMin: number;
  waitingWorkerId?: string;
  /** A worker at work whose desk a pet could keep company. */
  busyWorkerId?: string;
  returned: number;
  merged: number;
  testsFailed: number;
  /** Minutes since a worker was last working: 0 while one is. */
  quietMin: number;
  /** Minutes nobody has been on the floor: 0 while someone is. */
  awayMin: number;
  /** Someone is in the boss's office. */
  inBossOffice: boolean;
  /** The places a pet can be sent on this floor now. */
  places: PetPlace[];
}

const DAYS = ['日', '一', '二', '三', '四', '五', '六'];

export function dayPart(hour: number): string {
  return hour >= 23 || hour < 6 ? '深夜' : hour < 12 ? '上午' : hour < 18 ? '下午' : '晚上';
}

/** The summary JEV reads. */
export function briefOf(f: OfficeFacts): string {
  const at = `${String(f.hour).padStart(2, '0')}:${String(new Date(f.now).getMinutes()).padStart(2, '0')}`;
  const idle = Math.max(0, f.workers - f.working - f.waiting);
  const lines = [
    `办公室状态（现在 ${at}，周${DAYS[f.weekday]}，${dayPart(f.hour)}）`,
    `员工 ${f.workers} 位：在忙 ${f.working} 位，举手等老板回复 ${f.waiting} 位${f.waiting ? `（最久已等 ${f.longestWaitMin} 分钟）` : ''}，空闲 ${idle} 位`,
    `最近 10 分钟：交回 ${f.returned} 项，合并 ${f.merged} 次，测试或构建失败 ${f.testsFailed} 次`,
    f.working || !f.workers ? '' : `已有 ${f.quietMin} 分钟没有员工在忙`,
    f.awayMin ? `老板已有 ${f.awayMin} 分钟没来办公室` : f.inBossOffice ? '老板此刻在自己的小办公室里' : '老板此刻在办公室里',
  ];
  return lines.filter(Boolean).join('\n');
}

const bucket = (n: number, edges: number[]) => edges.findIndex((e) => n < e) + 1 || edges.length + 1;

/** Two states with the same signature get the same answer, so JEV is asked once. */
export function signatureOf(f: OfficeFacts): string {
  return [
    dayPart(f.hour),
    f.workers,
    f.working,
    f.waiting,
    f.waitingWorkerId ?? '',
    f.busyWorkerId ?? '',
    bucket(f.longestWaitMin, [1, 5, 15, 30]),
    f.returned,
    f.merged,
    f.testsFailed,
    bucket(f.quietMin, [1, 15, 60]),
    bucket(f.awayMin, [1, 20, 120]),
    f.inBossOffice ? 'in' : 'out',
    f.places.join(','),
  ].join('|');
}

/** The reason line's cause: the most notable thing in the summary, and its number. */
export function triggerOf(f: OfficeFacts): { trigger: PetTrigger; detail?: number } {
  if (f.merged) return { trigger: 'merged', detail: f.merged };
  if (f.testsFailed) return { trigger: 'tests_failed', detail: f.testsFailed };
  if (f.longestWaitMin * 60_000 >= LONG_WAIT_MS) return { trigger: 'waiting', detail: f.longestWaitMin };
  if (f.returned) return { trigger: 'returned', detail: f.returned };
  if (f.awayMin * 60_000 >= AWAY_MS) return { trigger: 'boss_away', detail: f.awayMin };
  if (f.workers && !f.working && f.quietMin * 60_000 >= QUIET_MS) return { trigger: 'idle', detail: f.quietMin };
  if (dayPart(f.hour) === '深夜') return { trigger: 'night' };
  return { trigger: 'routine' };
}
