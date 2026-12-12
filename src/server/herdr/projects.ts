// Project identity comes from Git, never from a task's workspace label or worktree folder name.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, realpath } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { HerdrAgent } from './mapping.js';
import { isGrillName } from '../../shared/grill-room.js';

export const LOBBY = { id: 'herdr-all', name: '大厅' };
export const OTHER = { id: 'herdr-other', name: '其他' };
/**
 * A floor: its name, the main folder's name (`repo`), and, for a floor that is a project, the project's shared git
 * folder (`git`, what the board robots read the GitHub remote from) and its `github`, `linear_project` and
 * `pipeline_repo_key` lines in the project table.
 */
export interface ProjectFloor { id: string; name: string; repo?: string; git?: string; github?: string; linear?: string; pipeline?: string }
/** The folder a project's shared git folder belongs to: its main checkout. Undefined for a bare repository or a submodule's git folder, which have no checkout of their own. */
export const projectRoot = (git: string): string | undefined => path.basename(git) === '.git' ? path.dirname(git) : undefined;
/** A project's floor, by the key its repository gives it (ProjectFloors.keyOf): its shared git folder. */
export const floorIdOf = (key: string): string => 'herdr-project-' + createHash('sha256').update(key).digest('hex').slice(0, 16);
const expand = (p: string) => p.startsWith('~/') ? path.join(os.homedir(), p.slice(2)) : p;
/** The repository of the questions the boss and the main conversation haven't put on a project yet: a grilling pane there meets in the lobby. `AGENT_OFFICE_GRILL_LOBBY_REPO`, else ~/projects/main-agent. */
export const grillLobbyRepo = (env: NodeJS.ProcessEnv = process.env): string => expand(env.AGENT_OFFICE_GRILL_LOBBY_REPO || '~/projects/main-agent');

export async function repository(cwd: string): Promise<string | undefined> {
  if (!path.isAbsolute(cwd)) return;
  const common = await new Promise<string>(resolve => {
    execFile('git', ['-C', cwd, 'rev-parse', '--path-format=absolute', '--git-common-dir'],
      { timeout: 2000, maxBuffer: 4096, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } },
      (err, out) => resolve(err ? '' : out.trim()));
  });
  if (!common) return;
  // realpath folds symlinked checkouts and external-volume worktrees into the same identity.
  return realpath(common).catch(() => undefined);
}

/** Read the project table's name/repo/other_repos fields, ignoring unrelated configuration. */
export function configured(text: string): { name: string; repos: string[]; github: string; linear: string; pipeline: string }[] {
  return text.split(/^\[projects\.[^\]]+\]\s*$/m).slice(1).flatMap(section => {
    const string = (key: string) => {
      const m = section.match(new RegExp(`^${key}\\s*=\\s*("(?:[^"\\\\]|\\\\.)*"|'[^']*')`, 'm'));
      if (!m) return '';
      try { return m[1][0] === "'" ? m[1].slice(1, -1) : JSON.parse(m[1]); } catch { return ''; }
    };
    const name = string('name'), repo = string('repo'), github = string('github'), linear = string('linear_project').trim(), pipeline = string('pipeline_repo_key').trim();
    const rest = section.match(/^other_repos\s*=\s*\[([^\]]*)\]/m)?.[1] ?? '';
    const others = [...rest.matchAll(/"((?:[^"\\]|\\.)*)"|'([^']*)'/g)].map(m => m[2] ?? JSON.parse(`"${m[1]}"`));
    return name && repo ? [{ name, repos: [repo, ...others].map(expand), github: /^[\w.-]+\/[\w.-]+$/.test(github) ? github : '', linear, pipeline }] : [];
  });
}

export class ProjectFloors {
  private recent = new Map<string, { signature: string; at: number }>();
  private cache = new Map<string, { until: number; value?: string }>();
  constructor(private file = process.env.AGENT_OFFICE_PROJECTS_TOML || '', private grillLobby = grillLobbyRepo()) {}

  private async common(cwd: string) {
    const cached = this.cache.get(cwd);
    if (cached && cached.until > Date.now()) return cached.value;
    const value = await repository(cwd);
    this.cache.set(cwd, { until: Date.now() + (value ? 10_000 : 2000), value });
    return value;
  }

  /** The key a repository's shared git folder gives its floor: the first repository of the project table's entry it is listed under, else its own folder. */
  async keyOf(common: string): Promise<string> {
    const catalog = configured(await readFile(this.file, 'utf8').catch(() => ''));
    for (const p of catalog) {
      for (const repo of p.repos) if ((await this.common(repo)) === common) return (await this.common(p.repos[0])) ?? common;
    }
    return common;
  }

  /**
   * Each pane's floor, and the floors in the building's order: the lobby, then the projects, most people first.
   * A pane with no agent name (the main conversation, a temporary chat) is on 其他 with the panes outside any
   * repository: the lobby seats nobody. `owl` is the main conversation's pane while the owl stands for it: it
   * sits on no floor, so it opens none, and stays on the books of the lobby, which is always there. A grilling
   * pane (shared/grill-room.ts) outside any repository, or in the one of questions not yet on a project
   * (grillLobbyRepo), meets in the lobby.
   */
  async group(agents: HerdrAgent[], owl?: string): Promise<{ floors: ProjectFloor[]; byPane: Map<string, ProjectFloor> }> {
    const catalog = configured(await readFile(this.file, 'utf8').catch(() => ''));
    const paths = [...new Set([...agents.map(a => a.foreground_cwd || a.cwd || ''), ...catalog.flatMap(p => p.repos), this.grillLobby])];
    const identities = new Map<string, string | undefined>();
    // Bound subprocess concurrency even when hundreds of tasks have different checkouts.
    for (let i = 0; i < paths.length; i += 8) await Promise.all(paths.slice(i, i + 8).map(async p => identities.set(p, await this.common(p))));
    const names = new Map<string, { key: string; name: string; github: string; linear: string; pipeline: string }>();
    for (const p of catalog) {
      const key = identities.get(p.repos[0]);
      if (!key) continue;
      for (const repo of p.repos) { const common = identities.get(repo); if (common) names.set(common, { key, name: p.name, github: p.github, linear: p.linear, pipeline: p.pipeline }); }
    }
    const byPane = new Map<string, ProjectFloor>();
    const groups = new Map<string, { floor: ProjectFloor; count: number; at: number }>();
    for (const a of agents) {
      const common = identities.get(a.foreground_cwd || a.cwd || '');
      const match = common ? names.get(common) : undefined;
      const key = match?.key ?? common;
      const root = key && (path.basename(key) === '.git' ? path.dirname(key) : key);
      const lobbyGrill = isGrillName(a.name) && (!common || common === identities.get(this.grillLobby));
      const floor = !a.name ? (a.pane_id === owl ? LOBBY : OTHER) : lobbyGrill ? LOBBY : !key ? OTHER : {
        id: floorIdOf(key),
        name: match?.name ?? path.basename(root!), repo: path.basename(root!), git: key, ...(match?.github ? { github: match.github } : {}), ...(match?.linear ? { linear: match.linear } : {}), ...(match?.pipeline ? { pipeline: match.pipeline } : {}),
      };
      byPane.set(a.pane_id, floor);
      const signature = JSON.stringify([a.agent_status, a.state_change_seq, a.terminal_title_stripped]);
      const old = this.recent.get(a.pane_id);
      const at = old?.signature === signature ? old.at : Date.now();
      this.recent.set(a.pane_id, { signature, at });
      const g = groups.get(floor.id) ?? { floor, count: 0, at: 0 };
      g.count++; g.at = Math.max(g.at, at); groups.set(floor.id, g);
    }
    for (const pane of this.recent.keys()) if (!byPane.has(pane)) this.recent.delete(pane);
    for (const cwd of this.cache.keys()) if (!identities.has(cwd)) this.cache.delete(cwd);
    const ordered = [...groups.values()].filter(g => g.floor.id !== LOBBY.id)
      .sort((a, b) => b.count - a.count || b.at - a.at || a.floor.id.localeCompare(b.floor.id));
    return { floors: [LOBBY, ...ordered.map(g => g.floor)], byPane };
  }
}
