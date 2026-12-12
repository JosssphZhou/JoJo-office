// Which Linear project each floor's whiteboard shows. The list is config/linear-boards.json in the
// repo; a file of the same name in the office's data folder replaces it whole.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export interface FloorRule {
  project: string;
  /** Repository names (a herdr workspace's `worktree.repo_name`) that belong to the project. */
  repos: string[];
  /** Words in a workspace's label that put it in the project (any case). */
  labels: string[];
}

export interface LinearBoardsConfig {
  today: { label: string; view: string; doneWithinDays: number };
  projectDoneWithinDays: number;
  floors: FloorRule[];
}

/** What the office knows of a herdr workspace, to pick its project by. */
export interface WorkspaceInfo {
  label: string;
  repo?: string;
}

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.length > 0) : []);
const num = (v: unknown, or: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : or);

/** Reads and checks a config; throws on anything that isn't one, so a bad file never half-applies. */
export function parseConfig(text: string): LinearBoardsConfig {
  const raw = JSON.parse(text) as Record<string, any>;
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.floors)) throw new Error('linear-boards: "floors" must be a list');
  const today = raw.today ?? {};
  return {
    today: { label: typeof today.label === 'string' && today.label ? today.label : '今天', view: typeof today.view === 'string' ? today.view : '', doneWithinDays: num(today.doneWithinDays, 0) },
    projectDoneWithinDays: num(raw.projectDoneWithinDays, 7),
    floors: raw.floors.map((f: any, i: number) => {
      if (!f || typeof f.project !== 'string' || !f.project) throw new Error(`linear-boards: floors[${i}] needs a "project"`);
      return { project: f.project, repos: strings(f.repos), labels: strings(f.labels) };
    }),
  };
}

/** The repo's own config file: found by walking up from here, since src/ and dist/server/ are different depths. */
function bundledConfig(): string {
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i++, dir = path.dirname(dir)) {
    const file = path.join(dir, 'config/linear-boards.json');
    if (existsSync(file)) return file;
  }
  return '';
}

export function loadConfig(dataDir: string, bundled = bundledConfig()): LinearBoardsConfig {
  for (const file of [path.join(dataDir, 'linear-boards.json'), bundled]) {
    if (!file || !existsSync(file)) continue;
    try {
      return parseConfig(readFileSync(file, 'utf8'));
    } catch (err) {
      console.warn(`agent-office: ${file} is not usable (${(err as Error).message}); trying the next one`);
    }
  }
  return { today: { label: '今天', view: '今天', doneWithinDays: 0 }, projectDoneWithinDays: 7, floors: [] };
}

/** The Linear project a workspace's floor shows: the first rule its repo or label matches, or null. */
export function projectFor(config: LinearBoardsConfig, ws: WorkspaceInfo | undefined): string | null {
  if (!ws) return null;
  const label = ws.label.toLowerCase();
  for (const rule of config.floors) {
    if (ws.repo && rule.repos.includes(ws.repo)) return rule.project;
    if (rule.labels.some((w) => label.includes(w.toLowerCase()))) return rule.project;
  }
  return null;
}
