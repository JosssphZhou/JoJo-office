// What a staff card knows about an employee beyond his pane (see StaffDetails in shared/protocol/herdr.ts):
// the model his session runs on (session-meta.ts), the model his task was dispatched with, and where the
// task stands, which comes from the task's handoff folder.
//
// Three files feed it, all personal to whoever runs a dispatcher, so each is off until an environment
// variable names it. AGENT_OFFICE_DISPATCH_BOOK is a JSON file listing the panes a task was registered
// for (pane, session, task file; herdr-dispatch-watch writes one). AGENT_OFFICE_DISPATCH_EVENTS is the dispatch
// log. AGENT_OFFICE_TASK_ROOTS is the folders the task files may be in, separated by colons: a task file is
// `<root>/…/<task folder>/<file>`, and the executor's handoff is `交回.md` in the same folder. A pane with no
// entry in the book, or whose task file is in no root, has no task here: its card says 未上报.
//
// The card opens a task's files through `document`, which takes the token this module made for the
// registration, never a path: the file is the one the book names, inside a root with no link on the
// way, a regular file, and cut to MAX_DOC bytes.

import { createHash } from 'node:crypto';
import { constants, lstatSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { open } from 'node:fs/promises';
import path from 'node:path';
import type { StaffDetails, StaffDoc, StaffDocReply, TaskStage } from '../../shared/protocol.js';
import { readDispatches, type DispatchRecord } from './dispatches.js';
import type { HerdrAgent } from './mapping.js';
import { logReader, type SessionReader } from './session-meta.js';

export interface DetailsOptions {
  /** A JSON object of registered tasks, keyed by name (herdr-dispatch-watch's list). Empty: none. */
  book?: string;
  /** The dispatch log. Empty: none. */
  events?: string;
  /** The folders task files may be in. Nothing outside them is ever opened. Empty: no task is shown. */
  roots?: string[];
  /** Where a session's model and effort come from; the session logs unless a test gives its own. */
  session?: SessionReader;
}

/** The task roots named by AGENT_OFFICE_TASK_ROOTS (colon-separated; none by default). */
export const taskRootsFromEnv = (): string[] => (process.env.AGENT_OFFICE_TASK_ROOTS ?? '').split(':').filter(Boolean);
export const bookFromEnv = (): string => process.env.AGENT_OFFICE_DISPATCH_BOOK ?? '';
/** The file the executor writes the result in. Its first line says where the task stands: `状态：已交回`. */
const HANDOFF = '交回.md';
const TASKFILES: Record<StaffDoc, (task: { dir: string; file: string }) => string> = { task: (t) => t.file, handoff: (t) => path.join(t.dir, HANDOFF) };
const MAX_DOC = 256 * 1024;
const FIRST_LINE_BYTES = 1024;
const EVENTS_TAIL = 4 * 1024 * 1024;
const STAGES: Record<string, TaskStage> = { 已交回: 'returned', 已合并: 'merged', 阻塞: 'blocked' };

interface Registered {
  name: string;
  paneId: string;
  session?: string;
  taskfile: string;
  runId?: string;
  label?: string;
  cwd?: string;
  agent?: string;
  registeredAt?: string;
  /** When it was registered (ms since the epoch). */
  at?: number;
}

/** A registered task as the dispatcher machine sees it: it needs the book entry whether or not its pane is still there. */
export interface BookTask {
  /** The book's name for it, which is the herdr name of the agent it went to. */
  name: string;
  /** Names one registration: a name registered again later is another task. */
  key: string;
  paneId: string;
  session?: string;
  runId?: string;
  /** The task's name in Chinese: its folder's name, else the label it was registered with. */
  task: string;
  cwd?: string;
  /** The CLI it runs on ("claude", "codex-cli"). */
  agent?: string;
  /** Where it stands, when its task file is in a root. */
  stage?: TaskStage;
}

/** Only the newest registrations are looked at: a book that has grown for months is not read in full every poll. */
const BOOK_TASKS = 60;

/** What is kept per pane: what the card shows, and where the task's files are (never sent to a browser). */
interface Held {
  staff?: StaffDetails;
  task?: { token: string; dir: string; file: string };
}

const text = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);

/** `p` with the links in it resolved, as far as it exists: a path whose last folders are gone still gets its real beginning. */
export function realish(p: string): string {
  const rest: string[] = [];
  for (let cur = path.resolve(p); ; cur = path.dirname(cur)) {
    try {
      return path.join(realpathSync(cur), ...rest.reverse());
    } catch {
      rest.push(path.basename(cur));
      if (cur === path.dirname(cur)) return path.resolve(p);
    }
  }
}

/** Opens a regular file that is not itself a link, and reads up to `max` bytes of it. */
export async function readFileSafe(file: string, max: number): Promise<{ text: string; truncated: boolean } | 'missing' | 'unavailable'> {
  try {
    const st = lstatSync(file);
    if (!st.isFile()) return 'unavailable';
    const fd = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const buf = Buffer.alloc(Math.min(st.size, max));
      const { bytesRead } = await fd.read(buf, 0, buf.length, 0);
      return { text: buf.subarray(0, bytesRead).toString('utf8'), truncated: st.size > max };
    } finally {
      await fd.close();
    }
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'unavailable';
  }
}

export class StaffDetailsSource {
  readonly book: string;
  private readonly events: string;
  private readonly roots: string[];
  private readonly session: SessionReader;
  private held = new Map<string, Held>();
  private cache = { book: { stamp: '', list: [] as Registered[] }, events: { stamp: '', list: [] as DispatchRecord[] } };

  constructor(opts: DetailsOptions & { events: string }) {
    this.book = opts.book ?? bookFromEnv();
    this.events = opts.events;
    this.roots = opts.roots ?? taskRootsFromEnv();
    this.session = opts.session ?? logReader();
  }

  /** Whether this office is told where tasks are registered: the dispatch book and the folders task files are in. */
  configured(): boolean {
    return !!this.book && this.roots.length > 0;
  }

  /** The registered tasks, read again only when the file changed. */
  private registered(): Registered[] {
    const c = this.cache.book;
    if (!this.book) return c.list;
    try {
      const st = statSync(this.book);
      const stamp = `${st.size}:${st.mtimeMs}`;
      if (stamp === c.stamp) return c.list;
      c.stamp = stamp;
      const parsed = JSON.parse(readFileSync(this.book, 'utf8'));
      c.list = Object.values(parsed && typeof parsed === 'object' ? parsed : {}).flatMap((r: any) => {
        const paneId = text(r?.pane_id);
        const taskfile = text(r?.taskfile);
        return paneId && taskfile ? [{ name: text(r.name) ?? '', paneId, session: text(r.session_id), taskfile, runId: text(r.run_id), label: text(r.label), cwd: text(r.cwd), agent: text(r.agent), registeredAt: text(r.registered_at), at: Date.parse(text(r.registered_at) ?? '') || undefined }] : [];
      });
    } catch {
      c.stamp = '';
      c.list = [];
    }
    return c.list;
  }

  private dispatches(): DispatchRecord[] {
    const c = this.cache.events;
    try {
      const st = statSync(this.events);
      const stamp = `${st.size}:${st.mtimeMs}`;
      if (stamp !== c.stamp) {
        c.stamp = stamp;
        c.list = readDispatches(this.events, EVENTS_TAIL);
      }
    } catch {
      c.stamp = '';
      c.list = [];
    }
    return c.list;
  }

  /** The task's folder name, the folder and the file, when the book's file is `<root>/…/<task folder>/<file>` in one of the roots. Anything else is not registered here. */
  private place(taskfile: string): { dir: string; name: string; file: string } | undefined {
    const real = realish(taskfile);
    for (const root of this.roots) {
      const base = realish(root);
      const rel = path.relative(base, real).split(path.sep);
      if (rel.length < 2 || rel.some((part) => !part || part === '..') || path.isAbsolute(rel[0])) continue;
      const dir = path.join(base, ...rel.slice(0, -1));
      return { dir, name: rel[rel.length - 2], file: path.join(dir, rel[rel.length - 1]) };
    }
    return undefined;
  }

  /** Where a task stands: its handoff's first line, else it's still being worked on. */
  private async stageOf(dir: string): Promise<{ stage: TaskStage; handoff: boolean }> {
    const r = await readFileSafe(path.join(dir, HANDOFF), FIRST_LINE_BYTES);
    if (typeof r === 'string') return { stage: 'working', handoff: false };
    const first = r.text.split('\n').find((l) => l.trim()) ?? '';
    const said = first.match(/^\s*状态\s*[：:]\s*(\S+)/)?.[1];
    return { stage: (said && STAGES[said]) || 'working', handoff: true };
  }

  /** The newest registered tasks, whether their panes are still there or not, each with where it stands. */
  async tasks(): Promise<BookTask[]> {
    const list = this.registered().slice(-BOOK_TASKS);
    return Promise.all(
      list.map(async (r) => {
        const place = this.place(r.taskfile);
        return {
          name: r.name,
          key: `${r.name}|${r.registeredAt ?? r.taskfile}`,
          paneId: r.paneId,
          session: r.session,
          runId: r.runId,
          task: place?.name ?? r.label ?? r.name,
          cwd: r.cwd,
          agent: r.agent,
          stage: place ? (await this.stageOf(place.dir)).stage : undefined,
        };
      }),
    );
  }

  /** Dispatch labels belong to the matching live pane and session, not a stale reused pane id. */
  labels(agents: readonly HerdrAgent[]): Map<string, string> {
    const registered = [...this.registered()].reverse();
    return new Map(agents.flatMap(a => {
      const r = registered.find(r => r.paneId === a.pane_id && (!a.name || r.name === a.name) && (!r.session || r.session === a.agent_session?.value));
      return r?.label ? [[a.pane_id, r.label] as const] : [];
    }));
  }

  /** Each pane's details, by pane id; a pane with nothing known is left out. */
  async read(agents: readonly HerdrAgent[]): Promise<Map<string, StaffDetails>> {
    const registered = this.registered();
    const dispatches = registered.length ? this.dispatches() : [];
    const held = new Map<string, Held>();
    await Promise.all(
      agents.map(async (a) => {
        const sessionId = text(a.agent_session?.value);
        const meta = await this.session(a).catch(() => undefined);
        const rec = registered.find((r) => r.paneId === a.pane_id && (!r.session || r.session === sessionId));
        const staff: StaffDetails = { ...(meta?.model ? { actualModel: meta.model } : {}), ...(meta?.effort ? { actualEffort: meta.effort } : {}) };
        let task: Held['task'];
        if (rec) {
          const place = this.place(rec.taskfile);
          const sent = rec.runId ? dispatches.find((d) => d.runId === rec.runId) : [...dispatches].reverse().find((d) => d.target === rec.name);
          if (sent?.judgement) Object.assign(staff, { dispatchJudgement: sent.judgement, recentDispatchJudgements: sent.recentJudgements });
          if (sent?.model) staff.requestedModel = sent.model;
          if (sent?.effort) staff.requestedEffort = sent.effort;
          const executor = sent?.executor || undefined;
          if (executor) staff.executor = executor;
          if (place) {
            const token = createHash('sha256').update(`${a.pane_id}\n${rec.taskfile}\n${sessionId ?? ''}`).digest('hex').slice(0, 24);
            const { stage, handoff } = await this.stageOf(place.dir);
            staff.stage = stage;
            staff.task = { name: place.name, token, handoff, ...(rec.at ? { startedAt: rec.at } : {}) };
            task = { token, dir: place.dir, file: place.file };
          }
        }
        if (Object.keys(staff).length) held.set(a.pane_id, { staff, task });
      }),
    );
    this.held = held;
    return new Map([...held].map(([pane, h]) => [pane, h.staff!]));
  }

  /** The text of one of a task's two files, for the card to show. `token` is the one the card was given with the task. */
  async document(paneId: string, token: string, which: StaffDoc): Promise<StaffDocReply> {
    const task = this.held.get(paneId)?.task;
    if (!task || task.token !== token || !(which in TASKFILES)) return { error: 'stale' };
    try {
      const st = lstatSync(task.dir);
      if (!st.isDirectory() || realpathSync(task.dir) !== task.dir) return { error: 'unavailable' };
    } catch (err) {
      return { error: (err as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'unavailable' };
    }
    const r = await readFileSafe(TASKFILES[which](task), MAX_DOC);
    if (typeof r === 'string') return { error: r };
    return r.truncated ? { text: r.text, truncated: true } : { text: r.text };
  }
}
