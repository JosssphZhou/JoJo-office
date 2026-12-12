// Which herdr pane is the main conversation, the one the owl stands for. Pure: the panes, their tabs'
// labels and the dispatch book's word on who sends the tasks come in from index.ts.
import os from 'node:os';
import path from 'node:path';
import type { HerdrAgent } from '../herdr/mapping.js';

/** The label of the tab the main conversation lives in. */
export const MAIN_TAB = '主对话';
/** The label of the workspace it lives in: kept when herdr restarts, which a tab's label isn't always. */
export const MAIN_SPACE = '主控';

/** The folder the main conversation runs in: `AGENT_OFFICE_MAIN_CWD`, else ~/projects/main-agent. Kept when it restarts in a new pane, which its tab's label and the book's pane aren't. */
export const mainCwd = (env: NodeJS.ProcessEnv = process.env): string => env.AGENT_OFFICE_MAIN_CWD?.trim() || path.join(os.homedir(), 'projects', 'main-agent');

/** A herdr id's number (`wYW` → YW, `p3` → 3): herdr counts them up in base 36, so a bigger one is newer. */
const idNumber = (id: string): number => parseInt(id.slice(1), 36) || 0;

/** The newest of these panes: by workspace, then by pane in it. */
function newest(panes: readonly HerdrAgent[]): HerdrAgent | undefined {
  const key = (a: HerdrAgent) => { const [space, pane = ''] = a.pane_id.split(':'); return [idNumber(space), idNumber(pane)]; };
  return [...panes].sort((a, b) => { const [sa, pa] = key(a), [sb, pb] = key(b); return sb - sa || pb - pa; })[0];
}

/** The one pane of these, or the one of them running an agent (a folder opened beside it runs none). */
function one(panes: readonly HerdrAgent[]): HerdrAgent | undefined {
  if (panes.length === 1) return panes[0];
  const agents = panes.filter((a) => a.agent);
  return agents.length === 1 ? agents[0] : undefined;
}

/**
 * The main conversation's pane, if one can be told apart. Only a pane with no agent name can be it,
 * and of those, in order: the newest Claude in its folder (`cwd`, see mainCwd); the one in the tab called 主对话; the one the dispatch book says sends the
 * tasks (`dispatchers`, the newest last); the one in the workspace called 主控 (`spaces`: workspace id
 * to label); the only one there is. Anything else is no owl: a pane that can't be told apart keeps its
 * desk on 其他.
 */
export function pickMainPane(agents: readonly HerdrAgent[], tabs: ReadonlyMap<string, string>, dispatchers: readonly string[], spaces: ReadonlyMap<string, string> = new Map(), cwd = mainCwd()): string | undefined {
  const unnamed = agents.filter((a) => !a.name);
  const inFolder = newest(unnamed.filter((a) => a.agent === 'claude' && (a.cwd === cwd || a.foreground_cwd === cwd)));
  if (inFolder) return inFolder.pane_id;
  const inTab = one(unnamed.filter((a) => a.tab_id && tabs.get(a.tab_id)?.trim() === MAIN_TAB));
  if (inTab) return inTab.pane_id;
  for (let i = dispatchers.length - 1; i >= 0; i--) {
    const found = unnamed.find((a) => a.pane_id === dispatchers[i]);
    if (found) return found.pane_id;
  }
  const inSpace = one(unnamed.filter((a) => spaces.get(a.workspace_id)?.trim() === MAIN_SPACE));
  if (inSpace) return inSpace.pane_id;
  return unnamed.length === 1 ? unnamed[0].pane_id : undefined;
}

/** The panes the book's tasks report back to (`notify_target`), oldest registration first. */
export function dispatchersOf(book: unknown): string[] {
  if (!book || typeof book !== 'object') return [];
  const rows = Object.values(book as Record<string, unknown>).flatMap((r) => {
    const row = r as { notify_target?: unknown; registered_at?: unknown };
    return typeof row?.notify_target === 'string' && row.notify_target ? [{ pane: row.notify_target, at: Date.parse(String(row.registered_at ?? '')) || 0 }] : [];
  });
  return rows.sort((a, b) => a.at - b.at).map((r) => r.pane);
}
