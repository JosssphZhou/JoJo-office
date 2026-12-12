// The work boards on the north wall (shared/workboards.ts): what waits on the boss's decision, what is being
// worked on and what went live, read from this machine's task folders and deploy record (read.ts). Only for a
// signed-in browser: everyone else gets the demo boards (http/routes/workboards.ts).
//
// Each floor hangs its own project's cards (boardsOn): a task's project is its folder under the root, and a floor is
// a project by its name (the project table's `name`, also the managers' folder); what went live is the deploy
// repository's floor's. A card whose project has no floor in the building, and the boss's list, which has no project,
// hang on 其他. The lobby shows the products instead (shared/lobby-boards.ts) and gets none.
//
// Where they are read from comes from the environment the office starts in: the task folders are
// AGENT_OFFICE_TASK_ROOTS (as for the staff cards), the deploy record AGENT_OFFICE_DEPLOYED (by default
// `deployed` in the office's home, where the deploy writes the commit it put live) and the repository
// AGENT_OFFICE_DEPLOY_REPO (by default the checkout this server runs from).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { showcaseOn } from '../../shared/lobby-boards.js';
import { WORK_BOARD_LIMIT, overlap, shippedFrom, shippedTitle, type WorkBoards, type WorkCard } from '../../shared/workboards.js';
import { Decisions } from '../boss-queue/decisions.js';
import { herdrSource } from '../herdr.js';
import { LOBBY, OTHER, floorIdOf, repository } from '../herdr/projects.js';
import type { Ctx } from '../office/context.js';
import { branchTitle, isBranch } from './branch-name.js';
import { expandRoot, keyOf, readAsks, readDeploys, tasksInProgress } from './read.js';

export interface WorkBoardsOptions {
  roots: string[];
  /** The file holding the deployed commit. */
  deployed: string;
  /** The repository the commit is in. */
  repo: string;
  /** The employee on a task, by the task folder's name. */
  who?: (task: string) => WorkCard['who'];
  now?: () => number;
}

/** A read is kept this long: every page on every floor asks every few seconds. */
const KEEP_MS = 3000;
/** A task once seen in progress can still be matched to what went live this long after its handoff moved on. */
const REMEMBER_MS = 24 * 3600_000;
/** How long the task a live branch-only commit was for is kept before it is looked for again (branch-name.ts). */
const BRANCH_NAME_MS = 60_000;

/** Where a card comes from: its task folder's project, the deploy repository (what went live), or nowhere (the boss's list). */
export type CardHome = { project: string } | 'deployed' | undefined;

/** Every card read, with each card's home by its key. */
export interface ReadBoards {
  boards: WorkBoards;
  homes: Map<string, CardHome>;
}

const limited = (b: WorkBoards): WorkBoards => ({ ...b, decisions: b.decisions.slice(0, WORK_BOARD_LIMIT), doing: b.doing.slice(0, WORK_BOARD_LIMIT), shipped: b.shipped.slice(0, WORK_BOARD_LIMIT) });

export class WorkBoardsSource {
  private decisions: Decisions;
  private roots: string[];
  private seen = new Map<string, WorkCard>();
  /** What each live commit that names only a branch is called instead, by commit. */
  private branchNames = new Map<string, { title: string; at: number }>();
  private last?: { at: number; value: Promise<ReadBoards> };
  private deployGit?: Promise<string | undefined>;

  constructor(private o: WorkBoardsOptions) {
    this.roots = [...new Set(o.roots.filter(Boolean).map(expandRoot))];
    this.decisions = new Decisions(o.roots);
  }

  private now() {
    return (this.o.now ?? Date.now)();
  }

  /** Every card, of every project, as many as a board holds. */
  async read(): Promise<WorkBoards> {
    return limited((await this.readAll()).boards);
  }

  /** Every card, of every project, with where each comes from; a board's limit is not applied yet. */
  readAll(): Promise<ReadBoards> {
    const now = this.now();
    if (!this.last || now - this.last.at >= KEEP_MS) this.last = { at: now, value: this.load(now) };
    return this.last.value;
  }

  /** The deploy repository's shared git folder, which names its floor (herdr/projects.ts); asked of git once. */
  deployRepository(): Promise<string | undefined> {
    return (this.deployGit ??= repository(this.o.repo));
  }

  /** A live card's title: `said` from its commit, or for a commit that names only a branch, the task it was for. */
  private async titleOf(sha: string, said: string, now: number): Promise<string> {
    if (!isBranch(said)) return said;
    const known = this.branchNames.get(sha);
    if (known && now - known.at < BRANCH_NAME_MS) return known.title;
    const title = await branchTitle(this.roots, this.o.repo, sha, said);
    this.branchNames.set(sha, { title, at: now });
    return title;
  }

  private async load(now: number): Promise<ReadBoards> {
    const [decided, asks, tasks, deploys] = await Promise.all([this.decisions.scan(), readAsks(this.roots), tasksInProgress(this.roots), readDeploys(this.o.deployed, this.o.repo, WORK_BOARD_LIMIT)]);

    // The boss's list first, in its order; then the managers' decisions it doesn't already ask about, oldest first.
    const homes = new Map<string, CardHome>();
    const askCards = asks.items.map((title): WorkCard => ({ key: keyOf('ask', title), title, at: asks.at }));
    const decisions = [
      ...askCards,
      ...decided.filter((d) => !asks.items.some((a) => overlap(d.task, a) >= 0.7)).map((d): WorkCard => {
        homes.set(`decision-${d.file}`, { project: d.project });
        return { key: `decision-${d.file}`, title: d.task, at: d.since };
      }),
    ];

    const doingNow = tasks.map((t): WorkCard => {
      const who = this.o.who?.(t.name);
      const key = keyOf('task', `${t.project}/${t.name}`);
      homes.set(key, { project: t.project });
      return { key, title: t.name, at: t.at, ...(who ? { who } : {}) };
    });
    for (const d of doingNow) this.seen.set(d.key, d);
    for (const [k, d] of this.seen) if (now - d.at > REMEMBER_MS && !doingNow.includes(d)) this.seen.delete(k);
    for (const [sha, n] of this.branchNames) if (now - n.at > REMEMBER_MS) this.branchNames.delete(sha);

    const shipped = await Promise.all(deploys.map(async (d): Promise<WorkCard> => ({ key: `commit-${d.sha}`, title: await this.titleOf(d.sha, shippedTitle(d.subject), now), at: d.at })));
    // Matched against the whole subject: the card says only its first clause, the task's name may be in a later one.
    const subjects = new Map(deploys.map((d) => [`commit-${d.sha}`, d.subject]));
    const from = shippedFrom(shipped, [...this.seen.values()], (c) => `${c.title}\n${subjects.get(c.key) ?? ''}`);
    for (const s of shipped) if (from.has(s.key)) s.from = from.get(s.key);
    const gone = new Set(from.values());
    for (const s of shipped) homes.set(s.key, 'deployed');

    return {
      boards: {
        decisions,
        // The newest started first: what is fresh is what someone is on.
        doing: doingNow.filter((d) => !gone.has(d.key)).sort((a, b) => b.at - a.at),
        shipped,
        readAt: now,
      },
      homes,
    };
  }
}

/** The checkout this server runs from: the folder of its package.json. */
function appDir(): string {
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 5; i++, dir = path.dirname(dir)) {
    try {
      if (JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')).name === 'agent-office') return dir;
    } catch {
      // keep looking
    }
  }
  return process.cwd();
}

const running = new WeakMap<Ctx, WorkBoardsSource>();

/** The office's work boards, made the first time a page asks. */
export function workBoardsOf(ctx: Ctx, env: NodeJS.ProcessEnv = process.env): WorkBoardsSource {
  let source = running.get(ctx);
  if (!source) {
    source = new WorkBoardsSource({
      roots: (env.AGENT_OFFICE_TASK_ROOTS ?? '').split(':'),
      deployed: env.AGENT_OFFICE_DEPLOYED || path.join(path.dirname(ctx.cfg.dataDir), 'deployed'),
      repo: env.AGENT_OFFICE_DEPLOY_REPO || appDir(),
      who: (task) => {
        const herdr = herdrSource(ctx);
        for (const floor of ctx.floors.values()) {
          const t = herdr.tasks(floor.id).tasks.find((x) => x.name === task && x.stage === 'working');
          const w = t && herdr.workers(floor).find((x) => x.id === t.workerId);
          if (w) return { name: w.name, color: w.color };
        }
        return undefined;
      },
    });
    running.set(ctx, source);
  }
  return source;
}

/**
 * The cards that hang on `floor`: its own project's, and on 其他 every card whose home has no floor in the building.
 * The lobby gets none. Each board holds the first WORK_BOARD_LIMIT of them.
 */
export async function boardsOn(ctx: Pick<Ctx, 'floors'>, source: WorkBoardsSource, floor: string): Promise<WorkBoards> {
  const { boards, homes } = await source.readAll();
  const byName = new Map<string, string>();
  for (const f of ctx.floors.values()) if (f.id !== LOBBY.id && f.id !== OTHER.id) byName.set(f.def.name.normalize('NFC'), f.id);
  const git = await source.deployRepository();
  const deployed = git ? floorIdOf(git) : undefined;
  const where = (c: WorkCard): string => {
    const home = homes.get(c.key);
    const id = home === 'deployed' ? deployed : home ? byName.get(home.project.normalize('NFC')) : undefined;
    return id && ctx.floors.has(id) && id !== LOBBY.id ? id : OTHER.id;
  };
  // The lobby hangs the products instead; with that off (LOBBY_SHOWCASE), every card, as before the boards were split.
  const on = (cards: WorkCard[]) => (floor !== LOBBY.id ? cards.filter((c) => where(c) === floor) : showcaseOn(floor) ? [] : cards);
  return limited({ ...boards, decisions: on(boards.decisions), doing: on(boards.doing), shipped: on(boards.shipped) });
}
