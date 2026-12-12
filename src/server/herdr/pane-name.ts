// Naming unnamed panes uses the owl's existing picker even when the owl is off.
import { readFileSync } from 'node:fs';
import { MAIN_PANE_NAME } from '../../shared/protocol/herdr.js';
import { dispatchersOf, pickMainPane } from '../owl/pick.js';
import type { HerdrAgent } from './mapping.js';
import type { WorkerInfo } from '../../shared/protocol/workers.js';

export function mainPaneForNaming(agents: readonly HerdrAgent[], tabs: ReadonlyMap<string, string>, bookFile: string, spaces: ReadonlyMap<string, string> = new Map()): string | undefined {
  let book: unknown;
  try { book = JSON.parse(readFileSync(bookFile, 'utf8')); } catch { /* No readable registration. */ }
  return pickMainPane(agents, tabs, dispatchersOf(book), spaces);
}

export function paneName(agent: HerdrAgent, main: string | undefined, tabs: ReadonlyMap<string, string>, spaces: ReadonlyMap<string, string>): Pick<WorkerInfo, 'name' | 'nameSource'> {
  if (agent.name) return { name: agent.name, nameSource: 'pane' };
  if (agent.pane_id === main) return { name: MAIN_PANE_NAME, nameSource: 'main' };
  const tab = tabs.get(agent.tab_id ?? '')?.trim();
  const workspace = spaces.get(agent.workspace_id)?.trim();
  // Reserve 主对话 for the selected pane, including when two tabs bear that label.
  if (tab && tab !== MAIN_PANE_NAME && !/^\d+$/.test(tab)) return { name: tab, nameSource: 'tab' };
  if (workspace && workspace !== MAIN_PANE_NAME) return { name: workspace, nameSource: 'workspace' };
  return { name: '未命名窗格', nameSource: 'fallback' };
}
