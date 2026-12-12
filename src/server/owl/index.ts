// The owl (信鸮, see shared/protocol/owl.ts): the main conversation, out of the lobby's desks and up in
// the loft, flying the errands the main conversation really runs. Off unless AGENT_OFFICE_OWL=1 (and
// the herdr source is on). Everything it reads is read-only and already there:
//
// - which pane is the main conversation: the tab labels (`herdr tab list`) and the dispatch book's
//   `notify_target`s (AGENT_OFFICE_DISPATCH_BOOK), see pick.ts;
// - a task dispatched, a task returned: the staff details the herdr source works out each poll, from
//   the same book and the task folders (herdr/deliverables.ts), see errands.ts;
// - a pull request merged: the ceremony's merge.celebrate (herdr/ceremony.ts);
// - waiting for the boss: the main conversation's own status;
// - a letter posted at the dispatcher machine: the herdr source's post (herdr/mailbox.ts), once it is typed in.
//
// The errand under way goes to every browser, whichever floor it's on: each page draws the owl on its
// own floor (client/features/owl/), flying out of the window when the errand is on another floor.
import { readFileSync, statSync } from 'node:fs';
import { featuresFromEnv } from '../../shared/features.js';
import { ANY_FLOOR, type OwlView } from '../../shared/protocol/owl.js';
import type { ServerMsg, WorkerInfo } from '../../shared/protocol.js';
import { bookFromEnv } from '../herdr/deliverables.js';
import type { HerdrAgent } from '../herdr/mapping.js';
import { ErrandWatch, Errands, type Seen } from './errands.js';
import { dispatchersOf, pickMainPane } from './pick.js';

export type { Seen } from './errands.js';

export interface OwlOptions {
  /** On or off; AGENT_OFFICE_OWL unless given. */
  enabled?: boolean;
  /** The dispatch book; AGENT_OFFICE_DISPATCH_BOOK unless given. */
  book?: string;
  now?: () => number;
}

export interface Owl {
  /** The main conversation's pane among these, or undefined (always, while the owl is off). */
  mainPane(agents: readonly HerdrAgent[], fresh?: boolean): Promise<string | undefined>;
  /** What a poll found: everyone else, and the main conversation (undefined when there's none). */
  poll(seen: readonly Seen[], main: WorkerInfo | undefined): void;
  /** Every message the herdr source sends to all: a merge sends the owl to the PR board. */
  heard(msg: ServerMsg): void;
  /** A letter was posted at the dispatcher machine on `floor` (ANY_FLOOR when it isn't known): the owl flies down to fetch it. */
  collect(floor: string): void;
  view(): OwlView | null;
  /** The main conversation's worker id while the owl stands for it. */
  workerId(): string | undefined;
  stop(): void;
}

export const NO_OWL: Owl = { mainPane: async () => undefined, poll() {}, heard() {}, collect() {}, view: () => null, workerId: () => undefined, stop() {} };

/** `herdr <kind> list`'s labels by id, or undefined when it didn't answer. */
function labelsOf(out: string, list: string, id: string): Map<string, string> | undefined {
  try {
    const rows = JSON.parse(out)?.result?.[list];
    return Array.isArray(rows) ? new Map(rows.filter((r) => typeof r?.[id] === 'string' && typeof r?.label === 'string').map((r) => [r[id], r.label])) : undefined;
  } catch {
    return undefined;
  }
}

/** How often the tab and workspace labels are read again. */
const TABS_MS = 10_000;

export function startOwl(ctx: { broadcast(msg: ServerMsg): void }, read: (args: string[]) => Promise<string>, options: OwlOptions = {}): Owl {
  if (!(options.enabled ?? featuresFromEnv(process.env).owl)) return NO_OWL;
  const now = options.now ?? Date.now;
  const bookFile = options.book ?? bookFromEnv();
  const watch = new ErrandWatch();
  const errands = new Errands();
  let tabs = new Map<string, string>();
  let spaces = new Map<string, string>();
  let tabsAt = -Infinity;
  let book = { stamp: '', dispatchers: [] as string[] };
  let main: WorkerInfo | undefined;
  let where = new Map<string, Seen>();
  let sent = '';
  let timer: NodeJS.Timeout | undefined;
  let stopped = false;

  function dispatchers(): string[] {
    if (!bookFile) return [];
    try {
      const st = statSync(bookFile);
      const stamp = `${st.size}:${st.mtimeMs}`;
      if (stamp !== book.stamp) book = { stamp, dispatchers: dispatchersOf(JSON.parse(readFileSync(bookFile, 'utf8'))) };
    } catch {
      book = { stamp: '', dispatchers: [] };
    }
    return book.dispatchers;
  }

  function view(): OwlView | null {
    return main ? { workerId: main.id, worker: main, waiting: main.status === 'needs_input', trip: errands.trip(now()) } : null;
  }

  /** Starts the next errand if it's time, and tells every page when anything they draw changed. */
  function send() {
    if (stopped) return;
    errands.advance(now());
    const v = view();
    const key = JSON.stringify(v && { ...v, trip: v.trip?.id });
    if (key !== sent) {
      sent = key;
      ctx.broadcast({ t: 'owl', owl: v });
    }
    clearTimeout(timer);
    const end = errands.endsAt();
    if (end !== undefined) {
      timer = setTimeout(send, Math.max(50, end - now()));
      timer.unref?.();
    }
  }

  return {
    async mainPane(agents, fresh = false) {
      if (fresh || now() - tabsAt >= TABS_MS) {
        tabsAt = now();
        const [tabsOut, spacesOut] = await Promise.all([read(['tab', 'list']).catch(() => ''), read(['workspace', 'list']).catch(() => '')]);
        try {
          const list = JSON.parse(tabsOut)?.result?.tabs;
          if (fresh && !Array.isArray(list)) return undefined;
          if (Array.isArray(list)) tabs = new Map(list.filter((t) => typeof t?.tab_id === 'string' && typeof t?.label === 'string').map((t) => [t.tab_id, t.label]));
        } catch {
          if (fresh) return undefined; // Never authorize writing from cached labels.
          // keep the labels from last time
        }
        spaces = labelsOf(spacesOut, 'workspaces', 'workspace_id') ?? (fresh ? new Map() : spaces);
      }
      return pickMainPane(agents, tabs, dispatchers(), spaces);
    },
    poll(seen, info) {
      main = info;
      where = new Map(seen.map((s) => [s.id, s]));
      for (const { errand, stop } of watch.diff(seen)) if (main) errands.add(errand, stop);
      send();
    },
    heard(msg) {
      if (msg.t !== 'merge.celebrate' || !main) return;
      const s = msg.workerId ? where.get(msg.workerId) : undefined;
      errands.add('merge', s ? { floor: s.floor, workerId: s.id, deskId: s.deskId } : { floor: ANY_FLOOR });
      send();
    },
    collect(floor) {
      if (!main) return;
      errands.add('collect', { floor });
      send();
    },
    view,
    workerId: () => main?.id,
    stop() {
      stopped = true;
      clearTimeout(timer);
    },
  };
}
