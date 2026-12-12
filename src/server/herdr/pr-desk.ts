// Which pull request is whose? An employee's pane works in a git folder on a branch, and a pull request
// has a head branch: the one whose branch is the folder's is his (the exact name, no guessing, so an
// employee with no pull request shows none). Nothing here asks GitHub: the open pull requests are the PR
// robot's list (server/boardbots/, kept five minutes), and the merged ones are what the merge ceremony
// reads every minute (herdr/ceremony.ts). Read only.
//
//   open or draft  the pull request is on the PR robot's list.
//   merged         it is on the ceremony's list of merged ones, for `RETAIN_MS` after it merged.
//   closed         it was on the open list and now is neither there nor merged, for `RETAIN_MS` after that.
//
// A pull request that left the open list stays "open" until the ceremony has read after that: the two
// lists are read at different times, and a merge must not show as a close in between.
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { githubUrl, type BotPull } from '../../shared/boardbots.js';
import type { DeskPrChecks, DeskPrState, WorkerInfo } from '../../shared/protocol.js';
import type { Ctx } from '../office/context.js';
import type { MergedPr } from './mergematch.js';

/** How long a merged or closed pull request stays on the employee who made it. */
export const RETAIN_MS = 30 * 60_000;
/** How long the branch a pane is on is trusted before its folder is read again. */
const BRANCH_MS = 15_000;
/** Branches that are where work lands, not work: a pane on one of them has no pull request of its own. */
const BASE_BRANCHES = new Set(['main', 'master', 'develop', 'trunk']);

export type DeskPr = NonNullable<WorkerInfo['pr']> & { state: DeskPrState; checks: DeskPrChecks };

/** The open pull requests of a floor's repository, as the PR robot has them (undefined when it can't read them). */
export interface FloorPulls {
  repo: string;
  pulls: BotPull[];
  /** When the list was read (ms since the epoch). */
  readAt: number;
}

export interface DeskPrDeps {
  pulls(floorId: string): Promise<FloorPulls | undefined>;
  merged(repo: string): { list: MergedPr[]; readAt: number } | undefined;
  branchOf(cwd: string): string | undefined;
  now?: () => number;
}

/** One employee's place: who, which floor, and the folder his pane is in. */
export interface Desk {
  id: string;
  floor: string;
  cwd?: string;
}

interface Gone {
  number: number;
  branch: string;
  draft: boolean;
  checks: DeskPrChecks;
  /** When the open list that no longer had it was read. */
  since: number;
  /** When it was found closed without merging. */
  closedAt?: number;
}

interface RepoState {
  pulls: BotPull[];
  readAt: number;
  gone: Map<number, Gone>;
}

const stateOf = (p: { draft: boolean }): DeskPrState => (p.draft ? 'draft' : 'open');

export class DeskPrs {
  private repos = new Map<string, RepoState>();
  private floors = new Map<string, string>();
  private desks = new Map<string, Desk>();
  private reading = new Set<string>();

  constructor(private deps: DeskPrDeps) {}

  private now() {
    return (this.deps.now ?? Date.now)();
  }

  /** Reads what the floors' open pull requests are now (in the background, from the PR robot's kept list), for `of` to answer from. Called on every poll. */
  track(desks: readonly Desk[]) {
    this.desks = new Map(desks.map((d) => [d.id, d]));
    const wanted = new Set<string>();
    for (const d of desks) if (d.cwd && this.branch(d.cwd)) wanted.add(d.floor);
    for (const floor of wanted) void this.read(floor);
  }

  private async read(floor: string) {
    if (this.reading.has(floor)) return;
    this.reading.add(floor);
    try {
      const got = await this.deps.pulls(floor);
      if (got) this.take(floor, got);
    } catch {
      // The PR robot has nothing to say: the employees keep what they showed.
    } finally {
      this.reading.delete(floor);
    }
  }

  private take(floor: string, got: FloorPulls) {
    this.floors.set(floor, got.repo);
    const had = this.repos.get(got.repo);
    if (had && had.readAt === got.readAt) return;
    const gone = new Map(had?.gone);
    const now = new Map(got.pulls.map((p) => [p.number, p]));
    for (const n of now.keys()) gone.delete(n);
    for (const [n, g] of gone) if (this.now() - (g.closedAt ?? g.since) >= RETAIN_MS) gone.delete(n);
    for (const p of had?.pulls ?? []) {
      if (!now.has(p.number) && p.branch) gone.set(p.number, { number: p.number, branch: p.branch, draft: p.draft, checks: p.checks, since: got.readAt });
    }
    this.repos.set(got.repo, { pulls: got.pulls, readAt: got.readAt, gone });
  }

  private branch(cwd: string): string | undefined {
    const b = this.deps.branchOf(cwd);
    return b && !BASE_BRANCHES.has(b) ? b : undefined;
  }

  /** The pull request of this employee: the one whose branch his pane is on, or undefined when none is. */
  of(id: string): DeskPr | undefined {
    const desk = this.desks.get(id);
    const repo = desk && this.floors.get(desk.floor);
    const state = repo ? this.repos.get(repo) : undefined;
    const branch = desk?.cwd ? this.branch(desk.cwd) : undefined;
    if (!repo || !state || !branch) return undefined;
    const pr = (number: number, st: DeskPrState, checks: DeskPrChecks): DeskPr => ({ number, url: githubUrl(repo, `pull/${number}`), state: st, checks });
    const now = this.now();
    const open = state.pulls.filter((p) => p.branch === branch).sort((a, b) => b.number - a.number)[0];
    if (open) return pr(open.number, stateOf(open), open.checks);
    const merged = this.deps.merged(repo);
    const done = merged?.list.filter((p) => p.headRefName === branch && now - Date.parse(p.mergedAt) < RETAIN_MS).sort((a, b) => Date.parse(b.mergedAt) - Date.parse(a.mergedAt))[0];
    if (done) return pr(done.number, 'merged', 'none');
    const left = [...state.gone.values()].filter((g) => g.branch === branch).sort((a, b) => b.number - a.number)[0];
    // One that merged (and has been shown so for as long as it stays) is not closed.
    if (!left || merged?.list.some((p) => p.number === left.number)) return undefined;
    if (left.closedAt !== undefined) return now - left.closedAt < RETAIN_MS ? pr(left.number, 'closed', 'none') : undefined;
    // Gone from the open list, and the ceremony has read since without finding it merged: closed. Until it has, it is open as it was
    // (for a while: a repo the ceremony does not watch never says).
    if (merged && merged.readAt > left.since) {
      left.closedAt = now;
      return pr(left.number, 'closed', 'none');
    }
    return now - left.since < RETAIN_MS ? pr(left.number, stateOf(left), left.checks) : undefined;
  }
}

/** The branch a folder is on, read from the git folder's HEAD (no process is started): undefined for a folder outside git or a detached HEAD. */
export function branchOfDir(cwd: string): string | undefined {
  for (let dir = path.resolve(cwd); ; dir = path.dirname(dir)) {
    let gitDir: string | undefined;
    try {
      const dot = path.join(dir, '.git');
      if (statSync(dot).isDirectory()) gitDir = dot;
      else {
        // A worktree's `.git` is a file that says where its git folder is.
        const where = /^gitdir:\s*(.+)$/m.exec(readFileSync(dot, 'utf8'))?.[1].trim();
        if (where) gitDir = path.resolve(dir, where);
      }
    } catch {
      // not here: look a folder up
    }
    if (gitDir) {
      try {
        return /^ref:\s*refs\/heads\/(.+)$/m.exec(readFileSync(path.join(gitDir, 'HEAD'), 'utf8'))?.[1].trim();
      } catch {
        return undefined;
      }
    }
    if (path.dirname(dir) === dir) return undefined;
  }
}

/** `branchOfDir` that reads a folder again only every few seconds: it is asked for every pane on every poll. */
export function cachedBranchOf(now: () => number = Date.now): (cwd: string) => string | undefined {
  const seen = new Map<string, { at: number; branch: string | undefined }>();
  return (cwd) => {
    const t = now();
    const had = seen.get(cwd);
    if (had && t - had.at < BRANCH_MS) return had.branch;
    const branch = branchOfDir(cwd);
    seen.set(cwd, { at: t, branch });
    return branch;
  };
}

/** The PR robot's list for a floor (loaded when first asked: the robot reads the herdr source, which makes this one, so neither imports the other up front). */
export function robotPulls(ctx: Ctx): DeskPrDeps['pulls'] {
  return async (floorId) => {
    const { boardBotsOf } = await import('../boardbots/index.js');
    const board = await boardBotsOf(ctx).board(floorId, 'pulls');
    return board.state === 'ok' && board.source === 'github' && board.from ? { repo: board.from, pulls: board.rows as BotPull[], readAt: board.readAt } : undefined;
  };
}
