// The reviews while the office watches herdr (see shared/meeting-room.ts): which are under way, who is
// in each, and which one has each floor's review desk. Read-only, and off unless the
// environment names what it reads: the task folders (AGENT_OFFICE_TASK_ROOTS) and, to tell which pane was
// sent which brief, a dispatcher's book or its notices (AGENT_OFFICE_DISPATCH_BOOK,
// AGENT_OFFICE_DISPATCH_INBOX: see meeting-links.ts).
//
// A review is the files in one task folder that share an item (meeting-folders.ts, meeting-files.ts).
// Its rounds, verdicts and what blocks delivery come from those files alone; the panes only say who is
// still here, and its reviewers sit at the review desk.

import { createHash } from 'node:crypto';
import { lstatSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { RECENT, ROOM_CHAIRS, VERDICT_LINGER, phaseOf, type RoomDocReply, type RoomFile, type RoomMeeting, type RoomReply, type RoomSeat, type RoomState } from '../../shared/meeting-room.js';
import type { WorkerInfo, WorkerStatus } from '../../shared/protocol.js';
import type { Ctx } from '../office/context.js';
import { bookFromEnv, readFileSafe, taskRootsFromEnv } from './deliverables.js';
import type { HerdrAgent } from './mapping.js';
import { taskFile, type TaskFile } from './meeting-files.js';
import { ReviewFolders, type FileInfo, type Review } from './meeting-folders.js';
import { PaneLinks } from './meeting-links.js';

export interface RoomOptions {
  /** A JSON object of the panes a task is registered for, keyed by name (herdr-dispatch-watch's list). Empty: none. */
  book?: string;
  /** The same dispatcher's notices, a JSON object per line: how a pane that has finished is still told from the rest. Empty: none. */
  inbox?: string;
  /** The folders task files are in. Nothing outside them is read. Empty: the room is off. */
  roots?: string[];
  /** The moment to show instead of now (ms since the epoch): files written after it aren't there yet. */
  asOf?: number;
  /** The clock, for tests. */
  now?: () => number;
}

/** What the environment asks for. AGENT_OFFICE_MEETING_AS_OF replays a moment (`2026-10-01T22:50:00+08:00`): for filming a review that is over, or looking into one. */
export function roomOptionsFromEnv(env: NodeJS.ProcessEnv = process.env): RoomOptions {
  const asOf = Date.parse(env.AGENT_OFFICE_MEETING_AS_OF ?? '');
  return { book: bookFromEnv(), inbox: env.AGENT_OFFICE_DISPATCH_INBOX ?? '', roots: taskRootsFromEnv(), ...(Number.isFinite(asOf) ? { asOf } : {}) };
}

/** A herdr pane as the office shows it: which employee it is, where, and how it's doing. */
interface RoomWorker {
  workerId: string;
  floor: string;
  /** The line over its head, else its herdr name. */
  label: string;
  status: WorkerStatus;
}

/** An open pane and the brief it was sent. */
interface Sent {
  paneId: string;
  workspace: string;
  dir: string;
  name: string;
  file: TaskFile;
  worker: RoomWorker;
  dispatcher?: string;
}

const MAX_DOC = 256 * 1024;
/** How often the task folders are looked through again. Who is in each review is worked out every time. */
const SCAN_MS = 5000;
/** The most reviews listed that are older than a day (their panes are still open), and the most files of one. */
const MAX_OLDER = 30;
const MAX_FILES = 28;
/** Round by round: the brief, the report, then what the developer was sent back with. */
const ORDER: Record<string, number> = { brief: 0, report: 1, rework: 2 };
/** The brief a task folder is named for. */
const FOLDER_BRIEF = '任务书.md';

const rooms = new WeakMap<Ctx, MeetingRoom>();
/** The office's meeting room (one that is off when herdr isn't the source). */
export const meetingRoomOf = (ctx: Ctx): MeetingRoom => rooms.get(ctx) ?? OFF;

export class MeetingRoom {
  readonly on: boolean;
  private readonly links: PaneLinks;
  private readonly folders: ReviewFolders;
  private readonly asOf: number | undefined;
  private readonly clock: () => number;
  private scannedAt = 0;
  private reviews: Review[] = [];
  private tables = new Map<string, string>();
  private docs = new Map<string, { dir: string; name: string }>();
  private current: RoomState = { on: false };
  private warned = false;

  constructor(opts: RoomOptions = {}) {
    this.asOf = opts.asOf;
    this.clock = opts.now ?? Date.now;
    this.links = new PaneLinks(opts.book ?? '', opts.inbox ?? '');
    this.folders = new ReviewFolders(opts.roots ?? [], this.clock);
    this.on = this.folders.roots.length > 0 && !!(opts.book || opts.inbox);
  }

  /** Makes this the office's room (see meetingRoomOf). */
  open(ctx: Ctx): this {
    rooms.set(ctx, this);
    return this;
  }

  close(ctx: Ctx) {
    if (rooms.get(ctx) === this) rooms.delete(ctx);
  }

  /**
   * Looks again, with herdr's list, the office's employees (each a pane on a floor) and its floors. It
   * never throws: a folder it can't read is a room with nothing new in it, not a failed poll.
   */
  async update(agents: readonly HerdrAgent[], staff: Iterable<{ paneId: string; project: string; info: Pick<WorkerInfo, 'id' | 'name' | 'topic' | 'status'> }>, floors: Iterable<{ id: string; def: { name: string } }>): Promise<void> {
    if (!this.on) return;
    const byPane = new Map([...staff].map((e) => [e.paneId, e]));
    const who = (paneId: string): RoomWorker | undefined => {
      const e = byPane.get(paneId);
      return e && { workerId: e.info.id, floor: e.project, label: e.info.topic ?? e.info.name, status: e.info.status };
    };
    try {
      await this.look(agents, who, new Map([...floors].map((f) => [f.def.name.normalize('NFC'), f.id])));
    } catch (err) {
      if (!this.warned) console.warn('agent-office: the meeting room could not read its folders:', (err as Error).message);
      this.warned = true;
    }
  }

  /** `who` says which employee a pane is; `floorByName` finds a project's floor (a review with nobody left is on the floor of the project whose manager's folder it is in). */
  private async look(agents: readonly HerdrAgent[], who: (paneId: string) => RoomWorker | undefined, floorByName: ReadonlyMap<string, string>) {
    const now = this.asOf ?? this.clock();
    const links = this.links.of(agents);
    // Who was sent a brief in which folder.
    const sent: Sent[] = [];
    for (const a of agents) {
      const link = links.get(a.pane_id);
      const worker = who(a.pane_id);
      const at = link && this.folders.place(link.taskfile);
      const file = at && taskFile(at.name);
      if (link && worker && at && file) sent.push({ paneId: a.pane_id, workspace: a.workspace_id, dir: at.dir, name: at.name, file, worker, dispatcher: link.dispatcher });
    }
    if (!this.scannedAt || this.clock() - this.scannedAt >= SCAN_MS) {
      this.scannedAt = this.clock();
      this.reviews = await this.folders.scan(now, sent.map((s) => s.dir));
    }
    const docs = new Map<string, { dir: string; name: string }>();
    const all: RoomMeeting[] = [];
    for (const r of this.reviews) {
      const { seats, briefs } = seatsOf(r, sent, who);
      const here = seats.filter((s) => s.role !== 'host');
      const last = r.rounds[r.rounds.length - 1];
      const stands = phaseOf(r.rounds);
      // A brief with no reviewer here to read it is waiting to be reviewed: not sent out yet, or its reviewer has gone.
      const phase = stands === 'reviewing' && !here.some((s) => s.role === 'review' && s.round === last?.n) ? 'pending' : stands;
      const project = this.folders.projectOf(r.dir);
      const floor = busiest(here.map((s) => s.floor)) ?? (project && floorByName.get(project));
      // It can have the table while it is under review or being put right and hasn't gone quiet (someone on it
      // is at work, or it moved within the day), and for a while after its verdict comes in.
      const moving = here.some((s) => s.status === 'working' || s.status === 'needs_input') || now - r.at < RECENT;
      const live =
        !!floor &&
        here.some((s) => s.floor === floor) &&
        (phase === 'reviewing' ? moving : phase === 'rework' ? moving && here.some((s) => s.role !== 'review') : phase !== 'pending' && last?.reportAt !== undefined && now - last.reportAt < VERDICT_LINGER);
      // Listed: the day's reviews, and older ones someone is still here for.
      if (!live && now - (last?.reportAt ?? r.at) >= RECENT && !here.length) continue;
      const files: RoomFile[] = [];
      const add = (f: FileInfo, kind: RoomFile['kind'], round?: number) => {
        if (files.length >= MAX_FILES) return;
        const token = createHash('sha256').update(`${r.dir}\n${f.name}`).digest('hex').slice(0, 24);
        docs.set(token, { dir: r.dir, name: f.name });
        files.push({ token, kind, name: f.name.normalize('NFC'), ...(round ? { round } : {}) });
      };
      // The folder's own brief, the briefs the review names and the ones its developers were sent; then round by round; then the handoff.
      const isBrief = (f: FileInfo) => f.kind === 'task' && [FOLDER_BRIEF, ...r.named, ...briefs].includes(f.name.normalize('NFC'));
      for (const f of r.folder.filter(isBrief)) add(f, 'task');
      for (const f of [...r.files].sort((a, b) => a.round - b.round || ORDER[a.kind] - ORDER[b.kind])) add(f, f.kind as RoomFile['kind'], f.round);
      for (const f of r.folder.filter((f) => f.kind === 'handoff' && !f.key)) add(f, 'handoff');
      all.push({ id: r.id, title: r.title, task: r.task, ...(floor ? { floor } : {}), phase, round: last?.n ?? 1, rounds: r.rounds, seats, files, at: r.at, live });
    }
    // The table on each floor: the one that has it keeps it while it's live; else under review or being put right before a verdict just in, the latest first.
    const active = (m: RoomMeeting) => (m.phase === 'reviewing' || m.phase === 'rework' ? 1 : 0);
    const tables = new Map<string, string>();
    for (const floor of new Set(all.filter((m) => m.live).map((m) => m.floor!))) {
      const can = all.filter((m) => m.live && m.floor === floor).sort((a, b) => active(b) - active(a) || b.at - a.at);
      const kept = can.find((m) => m.id === this.tables.get(floor)) ?? can[0];
      tables.set(floor, kept.id);
      sitDown(kept, floor);
    }
    this.tables = tables;
    const tabled = new Set(tables.values());
    const rank = (m: RoomMeeting) => (tabled.has(m.id) ? 2 : m.live ? 1 : 0);
    all.sort((a, b) => rank(b) - rank(a) || b.at - a.at);
    let older = 0;
    const meetings = all.filter((m) => m.live || now - m.at < RECENT || ++older <= MAX_OLDER);
    this.docs = docs;
    const body = { tables: Object.fromEntries(tables), meetings };
    const v = createHash('sha256').update(JSON.stringify(body)).digest('hex').slice(0, 16);
    this.current = { on: true, v, now, replay: this.asOf !== undefined, ...body };
  }

  /** What the page asked for: the room as it stands, or that the page's version `v` still holds. */
  state(v?: string): RoomReply {
    const s = this.current;
    return s.on && v && v === s.v ? { same: true } : s;
  }

  /** The text of one of a review's files, by the token the room gave with it: a regular file in its task folder, with no link on the way, cut to MAX_DOC. */
  async document(token: string): Promise<RoomDocReply> {
    const doc = this.docs.get(token);
    if (!doc) return { error: 'stale' };
    try {
      const st = lstatSync(doc.dir);
      if (!st.isDirectory() || realpathSync(doc.dir) !== doc.dir) return { error: 'unavailable' };
    } catch (err) {
      return { error: (err as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'unavailable' };
    }
    const r = await readFileSafe(path.join(doc.dir, doc.name), MAX_DOC);
    if (typeof r === 'string') return { error: r };
    return { text: r.text, name: doc.name.normalize('NFC'), ...(r.truncated ? { truncated: true } : {}) };
  }
}

const OFF = new MeetingRoom();

/** The floor most of them are on (the first, when it's a tie). */
function busiest(floors: readonly string[]): string | undefined {
  const count = new Map<string, number>();
  for (const f of floors) count.set(f, (count.get(f) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0];
}

/**
 * Who is in a review, of the panes still open: the reviewers sent its briefs, whoever was sent back
 * with its rework briefs, the developers its briefs name (or whose own brief is for the same item, or
 * who share a herdr workspace with one of the above: a task's panes are opened in one workspace), and
 * whoever sent them. With them, the briefs its developers were sent, for the window to open.
 */
function seatsOf(r: Review, sent: readonly Sent[], who: (paneId: string) => RoomWorker | undefined): { seats: RoomSeat[]; briefs: string[] } {
  const inFolder = sent.filter((s) => s.dir === r.dir);
  const picked = new Map<string, RoomSeat>();
  const spaces = new Set<string>();
  const take = (s: Sent, role: RoomSeat['role']) => {
    if (picked.has(s.paneId)) return;
    const round = role === 'review' || role === 'rework' ? s.file.round : undefined;
    picked.set(s.paneId, { role, workerId: s.worker.workerId, floor: s.worker.floor, name: s.worker.label, status: s.worker.status, ...(round ? { round } : {}) });
    spaces.add(s.workspace);
  };
  /** Someone sent to do the work, or to do it again. */
  const worksOn = (s: Sent) => (s.file.kind === 'task' ? 'dev' : s.file.kind === 'rework' ? 'rework' : undefined);
  for (const s of inFolder) if (s.file.key === r.key && (s.file.kind === 'brief' || s.file.kind === 'rework')) take(s, s.file.kind === 'brief' ? 'review' : 'rework');
  for (const s of inFolder) {
    const role = worksOn(s);
    // A plain brief (`任务书.md`, `开发任务书.md`) in a folder with one review is what that review is of.
    if (role && (r.named.has(s.name) || (role === 'dev' && s.file.key === r.key))) take(s, role);
  }
  if (picked.size) {
    for (const s of inFolder) {
      const role = worksOn(s);
      if (role && spaces.has(s.workspace)) take(s, role);
    }
  }
  const seats = [...picked.values()];
  const briefs = inFolder.filter((s) => picked.has(s.paneId) && s.file.kind === 'task').map((s) => s.name);
  // Whoever sent them, when that pane is an employee too and isn't already at the table.
  for (const paneId of new Set(inFolder.filter((s) => picked.has(s.paneId)).map((s) => s.dispatcher))) {
    const w = paneId ? who(paneId) : undefined;
    if (w && !seats.some((s) => s.workerId === w.workerId)) seats.push({ role: 'host', workerId: w.workerId, floor: w.floor, name: w.label, status: w.status });
  }
  const order = { review: 0, rework: 1, dev: 2, host: 3 } as const;
  seats.sort((a, b) => order[a.role] - order[b.role] || (b.round ?? 0) - (a.round ?? 0));
  return { seats, briefs };
}

/** Gives the reviewers of the review at a floor's review desk their chairs: the latest round's first, as far as the chairs go. */
function sitDown(m: RoomMeeting, floor: string) {
  const free: string[] = [...ROOM_CHAIRS.review];
  for (const s of m.seats) {
    if (s.floor !== floor || s.role !== 'review') continue;
    const chair = free.shift();
    if (chair) s.chair = chair;
  }
}
