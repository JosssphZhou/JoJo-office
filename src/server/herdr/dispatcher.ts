// What the dispatcher machine (client/features/slot) is told, from the two places a task can be seen being
// sent: the events log of azir's dispatch pipeline (a `dispatch` line each), and the dispatch book, the JSON
// file herdr-dispatch-watch keeps with one entry for every task registered by hand. A task in both spins the
// machine once. Both are read the way the staff card reads them (herdr/dispatches.ts, herdr/deliverables.ts),
// and both are off until an environment variable names them.
//
// The machine spins when a task is new, pays coins when its handoff says 已交回 and the jackpot when it says
// 已合并 (the stages of the staff card). What was in the book or the log when the office started is history
// and never spins. A book entry has no model: it is read from the pane's session once the pane has answered,
// so a new entry waits for that a few polls (WAIT_MS) and then spins with the CLI's name instead.

import { existsSync } from 'node:fs';
import path from 'node:path';
import type { ServerMsg, StaffDetails, TaskStage } from '../../shared/protocol.js';
import type { StaffDetailsSource } from './deliverables.js';
import { DispatchTail } from './dispatches.js';
import type { HerdrAgent } from './mapping.js';

/** What a poll knows about the panes: the agents herdr listed, what is known of each, and the name of its project. */
export interface Sight {
  agents: readonly HerdrAgent[];
  staff: ReadonlyMap<string, StaffDetails>;
  project(paneId: string): string | undefined;
}

/** How long a new book entry waits for its pane's model before the machine spins without it. */
const WAIT_MS = 20_000;
/** A task seen in one source is not spun again for what the other source says about it within this long. */
const SAME_TASK_MS = 10 * 60_000;

interface Known {
  stage: TaskStage;
  /** Set while the machine waits for the pane to tell its model. */
  since?: number;
}

export class Dispatcher {
  private readonly tail: DispatchTail;
  private readonly spun = new Map<string, number>();
  private readonly known = new Map<string, Known>();
  private started = false;

  constructor(
    private readonly events: string,
    private readonly book: string,
    private readonly details: StaffDetailsSource,
    private readonly now: () => number = Date.now,
  ) {
    this.tail = new DispatchTail(events);
  }

  /** Whether there is anything to read: a log or a book that exists. */
  connected(): boolean {
    return [this.events, this.book].some((f) => !!f && existsSync(f));
  }

  private seen(...keys: (string | undefined)[]): boolean {
    const at = this.now();
    return keys.some((k) => k !== undefined && at - (this.spun.get(k) ?? -Infinity) < SAME_TASK_MS);
  }

  private mark(...keys: (string | undefined)[]) {
    const at = this.now();
    for (const k of keys) if (k !== undefined) this.spun.set(k, at);
    for (const [k, t] of this.spun) if (at - t >= SAME_TASK_MS) this.spun.delete(k);
  }

  /** What to tell every browser after this poll, in order. */
  async poll(sight: Sight): Promise<ServerMsg[]> {
    const out: ServerMsg[] = [{ t: 'dispatcher.state', connected: this.connected() }];
    for (const d of await this.tail.read()) {
      if (this.seen(d.runId, d.target)) continue;
      this.mark(d.runId, d.target);
      const pane = sight.agents.find((a) => a.name === d.target)?.pane_id;
      out.push({ t: 'task.dispatch', ...d, ...(pane && sight.project(pane) ? { project: sight.project(pane) } : {}), key: d.runId ?? d.target });
    }
    if (this.book) out.push(...(await this.fromBook(sight)));
    return out;
  }

  private async fromBook(sight: Sight): Promise<ServerMsg[]> {
    const out: ServerMsg[] = [];
    const tasks = await this.details.tasks();
    const first = !this.started;
    this.started = true;
    const current = new Set(tasks.map((t) => t.key));
    for (const key of this.known.keys()) if (!current.has(key)) this.known.delete(key);
    for (const t of tasks) {
      let k = this.known.get(t.key);
      if (!k) {
        // What was in the book when the office started is history.
        k = { stage: first ? (t.stage ?? 'working') : 'working', ...(first ? {} : { since: this.now() }) };
        this.known.set(t.key, k);
      }
      if (k.since !== undefined) {
        const staff = sight.staff.get(t.paneId);
        const model = staff?.actualModel ?? staff?.requestedModel;
        const waited = this.now() - k.since;
        if ((model && sight.agents.some((a) => a.pane_id === t.paneId)) || waited >= WAIT_MS) {
          delete k.since;
          if (!this.seen(t.runId, t.name)) {
            this.mark(t.runId, t.name);
            const project = sight.project(t.paneId) ?? (t.cwd ? path.basename(t.cwd) : undefined);
            out.push({
              t: 'task.dispatch',
              target: t.name,
              model: model ?? t.agent ?? '',
              task: t.task,
              ts: this.now(),
              ...(t.agent ? { executor: t.agent } : {}),
              ...(project ? { project } : {}),
              ...(t.runId ? { runId: t.runId } : {}),
              key: t.key,
            });
          }
        }
      }
      if (t.stage && t.stage !== k.stage) {
        k.stage = t.stage;
        if (t.stage === 'returned' || t.stage === 'merged') out.push({ t: 'task.stage', key: t.key, target: t.name, task: t.task, stage: t.stage });
      }
    }
    return out;
  }
}
