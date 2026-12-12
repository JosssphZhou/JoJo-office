// Main-conversation discovery is also usable when the owl's drawing is turned off.
import { readFileSync } from 'node:fs';
import { dispatchersOf, pickMainPane } from '../owl/pick.js';
import { bookFromEnv } from './deliverables.js';
import type { HerdrAgent } from './mapping.js';

export function mainPanePicker(read: (args: string[]) => Promise<string>, book = bookFromEnv()) {
  return {
    async mainPane(agents: readonly HerdrAgent[]) {
      const [tabsOut, spacesOut] = await Promise.all([read(['tab', 'list']), read(['workspace', 'list']).catch(() => '')]);
      const list = JSON.parse(tabsOut)?.result?.tabs;
      if (!Array.isArray(list)) return undefined;
      const tabs = new Map<string, string>(list.filter(t => typeof t?.tab_id === 'string' && typeof t?.label === 'string').map(t => [t.tab_id, t.label]));
      let spaces = new Map<string, string>();
      try {
        const rows = JSON.parse(spacesOut)?.result?.workspaces;
        if (Array.isArray(rows)) spaces = new Map(rows.filter(w => typeof w?.workspace_id === 'string' && typeof w?.label === 'string').map(w => [w.workspace_id, w.label]));
      } catch { /* No workspace labels: the tab and the book still decide. */ }
      let dispatchers: string[] = [];
      try { if (book) dispatchers = dispatchersOf(JSON.parse(readFileSync(book, 'utf8'))); } catch { /* No book. */ }
      return pickMainPane(agents, tabs, dispatchers, spaces);
    },
  };
}
