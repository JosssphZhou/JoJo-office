// What the three board robots of a herdr floor show (see shared/boardbots.ts). Read only, and nothing
// here is sent to a pane, a repository or an issue.
//
//  PR robot     the floor's GitHub repository (the `github` line of the project table, else the `origin`
//               remote of the project's git folder): its open pull requests, with their checks.
//  Issues robot Linear, when this machine has a key and the floor has a project there: the whiteboard's
//               rules (server/linear/config.ts) name one, else the `linear_project` line of the project
//               table does. That project's issues in progress and with the today label. Otherwise the
//               repository's open GitHub issues.
//  Queue robot  the tasks registered for the floor's employees (herdr/deliverables.ts).
//
// Each source is read when a page asks and kept for five minutes (cache.ts). A source that is not set up
// on this machine is reported as not connected, never as an error.
import { execFile } from 'node:child_process';
import { githubRepoOf, githubUrl, sortTasks, unconnected, type BotAnswer, type BotBoard, type BotIssue, type BotKind, type BotPull, type BotTask } from '../../shared/boardbots.js';
import { herdrSource } from '../herdr.js';
import type { ProjectFloor } from '../herdr/projects.js';
import { linearPost, type Post } from '../linear/client.js';
import { loadConfig, projectFor, type LinearBoardsConfig } from '../linear/config.js';
import { findKey } from '../linear/key.js';
import type { Ctx } from '../office/context.js';
import { Kept, type Got } from './cache.js';
import { loadIssues, loadPulls, runGh, type Gh } from './github.js';
import { loadWork, type Work } from './linear.js';

export const TTL_MS = 5 * 60_000;
export const RETRY_MS = 60_000;

/** The tasks of a floor's employees, and whether the office is told where tasks are registered at all. */
export interface FloorTasks {
  configured: boolean;
  tasks: BotTask[];
}

export interface Deps {
  project(floorId: string): ProjectFloor | undefined;
  tasks(floorId: string): FloorTasks;
  gh?: Gh;
  /** The `origin` remote of a git folder; '' when there is none. */
  remote?: (gitDir: string) => Promise<string>;
  /** Linear, when this machine can reach it: how to ask, and the whiteboards' rules. */
  linear?: () => Promise<{ post: Post; config: LinearBoardsConfig } | undefined>;
  now?: () => number;
}

function originOf(gitDir: string): Promise<string> {
  return new Promise((resolve) => {
    execFile('git', ['--git-dir', gitDir, 'config', '--get', 'remote.origin.url'], { timeout: 3000, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } }, (err, out) => resolve(err ? '' : out.trim()));
  });
}

export class BoardBots {
  private gh: Gh;
  private pulls: Kept<BotPull[]>;
  private issues: Kept<BotIssue[]>;
  private work: Kept<Work>;
  private remotes: Kept<string>;

  constructor(private deps: Deps) {
    this.gh = deps.gh ?? runGh;
    const o = { ttl: TTL_MS, retry: RETRY_MS, now: deps.now };
    this.pulls = new Kept(o);
    this.issues = new Kept(o);
    this.work = new Kept(o);
    this.remotes = new Kept(o);
  }

  /** The GitHub repository of a floor's project, if it has one. */
  private async repoOf(p: ProjectFloor): Promise<string | undefined> {
    if (p.github) return p.github;
    if (!p.git) return undefined;
    const got = await this.remotes.get(p.git, () => (this.deps.remote ?? originOf)(p.git!));
    return got.ok ? githubRepoOf(got.value) : undefined;
  }

  async board(floorId: string, kind: BotKind): Promise<BotAnswer> {
    if (kind === 'queue') return this.queue(floorId);
    const project = this.deps.project(floorId);
    if (!project) return unconnected('no-herdr');
    if (kind === 'pulls') return this.pullBoard(project);
    return this.issueBoard(project);
  }

  private queue(floorId: string): BotBoard<BotTask> {
    const { configured, tasks } = this.deps.tasks(floorId);
    if (!configured) return unconnected('no-dispatch');
    return { state: 'ok', source: 'dispatch', rows: sortTasks(tasks), readAt: (this.deps.now ?? Date.now)() };
  }

  private async pullBoard(p: ProjectFloor): Promise<BotBoard<BotPull>> {
    const repo = await this.repoOf(p);
    if (!repo) return unconnected('no-repo');
    return this.fromGithub(repo, 'pulls', await this.pulls.get(repo, () => loadPulls(this.gh, repo)));
  }

  private async issueBoard(p: ProjectFloor): Promise<BotBoard<BotIssue>> {
    const linear = await this.linearBoard(p);
    if (linear) return linear;
    const repo = await this.repoOf(p);
    if (!repo) return unconnected('no-repo');
    return this.fromGithub(repo, 'issues', await this.issues.get(repo, () => loadIssues(this.gh, repo)));
  }

  /** The floor's Linear project, if this machine has a key and the whiteboard rules or the project table name one; undefined sends the robot to GitHub. */
  private async linearBoard(p: ProjectFloor): Promise<BotBoard<BotIssue> | undefined> {
    const reach = await this.deps.linear?.().catch(() => undefined);
    const project = reach && (projectFor(reach.config, { label: p.name, repo: p.repo }) ?? p.linear);
    if (!reach || !project) return undefined;
    const got = await this.work.get(project, () => loadWork(reach.post, project, reach.config.today.label));
    // Linear can't be read and nothing older is kept: GitHub still has the project's issues.
    if (!got.ok) return undefined;
    return { state: 'ok', source: 'linear', from: project, page: got.value.page, rows: got.value.rows, readAt: got.readAt, ...(got.stale ? { stale: true, error: got.error } : {}) };
  }

  private fromGithub<R>(repo: string, kind: 'pulls' | 'issues', got: Got<R[]>): BotBoard<R> {
    const base = { source: 'github' as const, from: repo, page: githubUrl(repo, kind === 'pulls' ? 'pulls' : 'issues') };
    if (!got.ok) {
      if (got.kind === 'no-gh') return { ...unconnected('no-gh'), ...base };
      if (got.kind === 'signed-out') return { ...unconnected('gh-signed-out'), ...base };
      return { state: 'failed', ...base, rows: [], readAt: 0, error: got.kind };
    }
    return { state: 'ok', ...base, rows: got.value, readAt: got.readAt, ...(got.stale ? { stale: true, error: got.error } : {}) };
  }
}

const running = new WeakMap<Ctx, BoardBots>();

/** The office's board robots, made the first time a page asks. */
export function boardBotsOf(ctx: Ctx): BoardBots {
  let bots = running.get(ctx);
  if (!bots) {
    let reach: Promise<{ post: Post; config: LinearBoardsConfig } | undefined> | undefined;
    bots = new BoardBots({
      project: (id) => herdrSource(ctx).project(id),
      tasks: (id) => herdrSource(ctx).tasks(id),
      linear: () =>
        (reach ??= findKey().then((found) => (found ? { post: linearPost(found.key), config: loadConfig(ctx.cfg.dataDir) } : undefined))),
    });
    running.set(ctx, bots);
  }
  return bots;
}
