// The lobby's honor wall (shared/honor-wall.ts), as the herdr office keeps it: every pull request merged in the
// repositories the merge ceremony watches (herdr/ceremony.ts), when it merged, and whose it was when the office
// could tell. Saved in .agent-office/honor-wall.json, so a restart keeps whose each merge was.
//
// Where the merges come from: the same `gh pr list --state merged` the ceremony asks each repository every minute.
// The wall reads the whole list (gh pages through it a hundred at a time) once the office has first looked at the
// panes and every half hour after, for the building's count and for what the ceremony never announces: what merged
// while the office was down. In between, the ceremony's own announcements come in as they happen, with the employee
// it matched by branch.
//
// Whose a merge is: the employee the ceremony named when it announced it; or, for a merge read from gh within the
// weeks the wall shows, the one employee in the office now whose name or folder fits its branch (matchWorker). A
// merge nobody fits counts for the building's milestones and for nobody's trophy.

import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { HONOR_FLOOR, HONOR_MILESTONES, HONOR_RANKING, HONOR_WEEKS, honorName, type HonorTop, type HonorWall, type HonorWeek } from '../../shared/honor-wall.js';
import type { ServerMsg, WorkerInfo } from '../../shared/protocol.js';
import type { Ctx } from '../office/context.js';
import { parseLanding } from '../gacha.js';
import type { Landings } from '../landings.js';
import { runGh, watchedRepos } from './ceremony.js';
import { matchWorker, parseMergedPrs, type MatchWorker } from './mergematch.js';

/** How often the whole list of merged pull requests is read again; and how often the wall checks whether a new week has begun. */
const READ_EVERY_MS = 30 * 60_000;
const CHECK_EVERY_MS = 60_000;
/** The most merged pull requests read from one repository: gh asks GitHub for them a hundred at a time, and stops at the last. */
const READ_LIMIT = 5000;

/** A merge as the wall keeps it: the pull request (`owner/name#12`), when it merged (ms since the epoch), and whose it was. */
export interface HonorMerge {
  key: string;
  at: number;
  by?: { id: string; name: string };
  branch?: string;
}

/** Midnight at the start of the Monday of the week `at` falls in, by the office's clock. */
export function weekStart(at: number): number {
  const d = new Date(at);
  d.setHours(0, 0, 0, 0);
  // getDay() counts from Sunday (0): a Sunday is the last day of the week that began six days before it.
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}

/** The Monday `n` weeks after the one `monday` is (before it, for a negative `n`), by the calendar, so a change of clocks doesn't move it. */
function weeksOn(monday: number, n: number): number {
  const d = new Date(monday);
  d.setDate(d.getDate() + 7 * n);
  return d.getTime();
}

/** The office's date of `at`: `2026-10-05`. */
export function dayOf(at: number): string {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** A week's employees by how many of its merges were theirs, the most first; of two with as many, the one who got there first. */
function rank(merges: readonly HonorMerge[]): HonorTop[] {
  const by = new Map<string, HonorTop & { last: number }>();
  // Oldest first, so each keeps the name it had at its latest merge.
  for (const m of merges) {
    if (!m.by) continue;
    by.set(m.by.id, { name: m.by.name, count: (by.get(m.by.id)?.count ?? 0) + 1, last: m.at });
  }
  return [...by.values()].sort((a, b) => b.count - a.count || a.last - b.last).map(({ name, count }) => ({ name, count }));
}

/** What the wall shows at `now`, from every merge counted: this week and the ones before it, and the milestones. */
export function wallOf(merges: Iterable<HonorMerge>, now: number): HonorWall {
  const all = [...merges].sort((a, b) => a.at - b.at || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const thisWeek = weekStart(now);
  const weeks: HonorWeek[] = [];
  let ranking: HonorTop[] = [];
  for (let i = 0; i < HONOR_WEEKS; i++) {
    const from = weeksOn(thisWeek, -i);
    const to = weeksOn(from, 1);
    const that = all.filter((m) => m.at >= from && m.at < to);
    const ranked = rank(that);
    if (i === 0) ranking = ranked.slice(0, HONOR_RANKING);
    weeks.push(ranked[0] ? { week: dayOf(from), merged: that.length, top: ranked[0] } : { week: dayOf(from), merged: that.length });
  }
  const milestones = HONOR_MILESTONES.map((goal) => (all.length >= goal ? { goal, reached: dayOf(all[goal - 1].at) } : { goal }));
  return { total: all.length, weeks, ranking, milestones };
}

/** A pull request as the wall names it: `owner/name#12`. */
const KEY = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}(?:#\d{1,9}|@[0-9a-f]{12})$/;
/** An employee's id in the herdr office (herdr/mapping.ts idOf). */
const ID = /^[A-Za-z0-9_-]{1,80}$/;
/** How far ahead of the office's clock a merge may say it happened (a clock a little off), and still count. */
const SKEW_MS = 24 * 3600_000;

/** Whose a merge was, cleaned: undefined unless the id is an employee's and the name has something in it. */
function whose(id: unknown, name: unknown): HonorMerge['by'] {
  const clean = honorName(name);
  return typeof id === 'string' && ID.test(id) && clean ? { id, name: clean } : undefined;
}

/** Every merge the wall has counted, in the office's data folder. A broken file is an empty wall; what's read back is checked as what comes in. */
export class HonorLedger {
  private readonly merges = new Map<string, HonorMerge>();
  private readonly branches = new Map<string, Set<'pr' | 'land'>>();

  constructor(private readonly file: string) {
    this.load();
  }

  all(): Iterable<HonorMerge> {
    return this.merges.values();
  }

  /** Whether `key` is counted already, with whose it was. */
  credited(key: string): boolean {
    return !!this.merges.get(key)?.by;
  }

  /** Counts merge `key`, once, and whose it was if that's known now and wasn't before. Whether anything changed. */
  note(key: string, at: number, id?: string, name?: string, branch?: string): boolean {
    if (!KEY.test(key) || !Number.isFinite(at) || at <= 0 || at > Date.now() + SKEW_MS) return false;
    const by = whose(id, name);
    const repo = key.split(/[#@]/)[0];
    const branchKey = branch && /^[^\s\u0000-\u001f\u007f]{1,200}$/.test(branch) ? `${repo}@${branch}` : undefined;
    // A branch deployed and later merged as a PR is one change, regardless of arrival order.
    const kind = key.includes('#') ? 'pr' : 'land';
    if (branchKey && this.branches.get(branchKey)?.has(kind === 'pr' ? 'land' : 'pr') && !this.merges.has(key)) return false;
    const had = this.merges.get(key);
    if (had) {
      let updated = false;
      if (!had.branch && branchKey) {
        had.branch = branch;
        const kinds = this.branches.get(branchKey) ?? new Set<'pr' | 'land'>();
        kinds.add(kind);
        this.branches.set(branchKey, kinds);
        updated = true;
      }
      if (!had.by && by) { had.by = by; updated = true; }
      return updated;
    }
    this.merges.set(key, { key, at, ...(by ? { by } : {}), ...(branchKey ? { branch } : {}) });
    if (branchKey) {
      const kinds = this.branches.get(branchKey) ?? new Set<'pr' | 'land'>();
      kinds.add(kind);
      this.branches.set(branchKey, kinds);
    }
    return true;
  }

  save() {
    try {
      writeFileSync(this.file, JSON.stringify({ merges: [...this.merges.values()] }), { mode: 0o600 });
    } catch {
      // disk issues shouldn't take the office down
    }
  }

  private load() {
    let saved: unknown;
    try {
      saved = JSON.parse(readFileSync(this.file, 'utf8'));
    } catch {
      return; // none yet, or a broken file: an empty wall
    }
    const list = (saved as { merges?: unknown } | null)?.merges;
    if (!Array.isArray(list)) return;
    for (const raw of list as Partial<{ key: unknown; at: unknown; branch: unknown; by: { id?: unknown; name?: unknown } }>[]) {
      if (!raw || typeof raw !== 'object' || typeof raw.key !== 'string' || typeof raw.at !== 'number' || this.merges.has(raw.key)) continue;
      this.note(raw.key, raw.at, raw.by?.id as string | undefined, raw.by?.name as string | undefined,
        typeof raw.branch === 'string' && raw.branch.length <= 200 ? raw.branch : undefined);
    }
  }
}

export interface HonorWallOptions {
  /** The employees in the office now, as the ceremony matches merges to them by branch. */
  workers(): MatchWorker[];
  /** An employee in the office now, for the task name over their head; undefined once they've gone. */
  worker(id: string): Pick<WorkerInfo, 'name' | 'topic' | 'headLabel' | 'mainPane'> | undefined;
  /** Runs `gh` with these arguments and returns what it printed ('' for any failure): the ceremony's, unless a test gives one. */
  gh?: (args: string[]) => Promise<string>;
  repos?: string[];
  now?: () => number;
  readEveryMs?: number;
  landings?: Landings;
}

export interface HonorWallSource {
  /** What the wall shows now. */
  view(): HonorWall;
  /** Something the ceremony told every browser: a merge counts, the employee it names credited with it. */
  heard(msg: ServerMsg): void;
  /**
   * Reads every watched repository's merged pull requests. The herdr source asks for the first read once it has
   * looked at the panes, so the employees are there to match; after that the wall reads every half hour.
   */
  read(): Promise<void>;
  stop(): void;
}

const running = new WeakMap<object, HonorWallSource>();
/** The office's honor wall, while the herdr source keeps one. */
export const honorWallOf = (ctx: object): HonorWallSource | undefined => running.get(ctx);

/**
 * The name an employee goes by on the wall: the task name over their head and on their task card, as the page
 * puts it (client/shared/worker-title.ts titleOf), when the office learns the merge was theirs.
 */
const taskName = (w: Pick<WorkerInfo, 'name' | 'topic' | 'headLabel' | 'mainPane'>) => (w.mainPane ? '主对话' : w.headLabel?.name || w.topic || w.name);

export function startHonorWall(ctx: Ctx, options: HonorWallOptions): HonorWallSource {
  const gh = options.gh ?? runGh;
  const repos = options.repos ?? watchedRepos();
  const now = options.now ?? Date.now;
  const ledger = new HonorLedger(path.join(ctx.cfg.dataDir, 'honor-wall.json'));
  const nameOf = (id: string | undefined) => {
    const w = id ? options.worker(id) : undefined;
    return w && taskName(w);
  };
  let sent = '';
  let stopped = false;
  let reading: Promise<void> | undefined;

  const view = () => wallOf(ledger.all(), now());
  /** Tells everyone in the lobby what the wall shows, when that has changed: a merge counted, or a new week begun. */
  function send() {
    const wall = view();
    const json = JSON.stringify(wall);
    if (json === sent || stopped) return;
    sent = json;
    const lobby = ctx.floors.get(HONOR_FLOOR);
    if (lobby) ctx.toFloor(lobby, { t: 'honor.wall', wall });
  }

  async function readAll() {
    // Within the weeks the wall shows, a merge whose branch fits an employee in the office now is theirs.
    const since = weeksOn(weekStart(now()), 1 - HONOR_WEEKS);
    let changed = false;
    for (const repo of repos) {
      const list = parseMergedPrs(await gh(['pr', 'list', '-R', repo, '--state', 'merged', '--limit', String(READ_LIMIT), '--json', 'number,title,headRefName,mergedAt']));
      // A failed run prints nothing, and says nothing about what merged: the next read tries again.
      if (stopped) return;
      if (!list) continue;
      for (const pr of list) {
        const key = `${repo}#${pr.number}`;
        const at = Date.parse(pr.mergedAt);
        const id = at >= since && !ledger.credited(key) ? matchWorker(pr.headRefName, repo, options.workers()) : undefined;
        if (ledger.note(key, at, id, nameOf(id), pr.headRefName)) changed = true;
      }
    }
    // Read the cached lines, not the file: the jar already owns its sole log reader and poller.
    for (const line of options.landings?.lines() ?? []) {
      const l = parseLanding(line);
      if (!l?.repo || !l.at) continue;
      const key = `${l.repo}@${l.commit.slice(0, 12)}`;
      const id = l.at >= since && !ledger.credited(key) ? matchWorker(l.branch, l.repo, options.workers()) : undefined;
      if (ledger.note(key, l.at, id, nameOf(id), l.branch)) changed = true;
    }
    if (changed) ledger.save();
    send();
  }
  const read = () => (reading ??= readAll().finally(() => (reading = undefined)));

  const readTimer = setInterval(() => void read().catch(() => {}), options.readEveryMs ?? READ_EVERY_MS);
  const checkTimer = setInterval(send, CHECK_EVERY_MS);
  readTimer.unref();
  checkTimer.unref();

  const source: HonorWallSource = {
    view,
    read,
    heard(msg) {
      if (msg.t !== 'merge.celebrate') return;
      const key = msg.commit ? `${msg.repo}@${msg.commit.slice(0, 12)}` : `${msg.repo}#${msg.number}`;
      if (!ledger.note(key, msg.mergedAt, msg.workerId, nameOf(msg.workerId), msg.branch)) return;
      ledger.save();
      send();
    },
    stop() {
      stopped = true;
      clearInterval(readTimer);
      clearInterval(checkTimer);
      running.delete(ctx);
    },
  };
  running.set(ctx, source);
  return source;
}
