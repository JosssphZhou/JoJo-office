// The grilling panes in the meeting rooms (see shared/grill-room.ts): which chair each takes on its floor,
// what each is about, whether the boss is answering it, and whether its spec is written. herdr.ts seats
// them with the rest of a poll (seat) and tells this what herdr listed (update); GET /meetings/grills
// hands the page what it found (state).
//
// A grilling pane is an interactive one, which the dispatcher doesn't register, so its task folder is
// found in the task folders (AGENT_OFFICE_TASK_ROOTS) by itself: the folder whose `窗格ID` file holds its
// pane id, else the folder named for its label (`kar-plain 本地化追问` is `kar-plain本地化追问` or
// `kar-plain本地化`). Without task folders a grilling pane still sits down; it just never shows final.

import { createHash } from 'node:crypto';
import { lstat, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { GRILL_CHAIRS, SPEC_FILE, isGrillName, type Grill, type GrillReply, type GrillState } from '../../shared/grill-room.js';
import type { WorkerInfo } from '../../shared/protocol.js';
import type { Ctx } from '../office/context.js';
import { taskRootsFromEnv } from './deliverables.js';
import type { HerdrAgent } from './mapping.js';

/** The file in a task folder naming the pane it was opened for, which the main conversation may write. */
export const PANE_FILE = '窗格ID';
/** How often a grilling pane whose folder hasn't been found is looked for again (ms). */
const LOOK_MS = 30_000;
/** The most task folders looked through in one root. */
const MAX_DIRS = 600;

export interface GrillOptions {
  /** The folders task folders are in. Empty: no folder is looked for, and nothing shows final. */
  roots?: string[];
  /** How often a pane whose folder isn't found is looked for again (ms), LOOK_MS unless a test says. */
  lookMs?: number;
}

/** An employee as herdr.ts keeps it, as far as seating a grilling pane goes. */
export interface GrillEntry {
  info: Pick<WorkerInfo, 'id' | 'deskId' | 'createdAt' | 'name' | 'topic'>;
  paneId: string;
  project: string;
  origName: string;
  desks: Map<string, string>;
  owl?: boolean;
}

const rooms = new WeakMap<Ctx, GrillRoom>();
/** The office's grilling panes (none when herdr isn't the source). */
export const grillRoomOf = (ctx: Ctx): GrillRoom => rooms.get(ctx) ?? OFF;

/** A label or a folder's name as the two are matched: no spaces, any case, and the same with or without 追问 at the end. */
const norm = (s: string) => s.normalize('NFC').toLowerCase().replace(/\s+/g, '').replace(/追问$/, '');

export class GrillRoom {
  private readonly roots: string[];
  private current: GrillState = { v: 'none', grills: [] };
  /** Each grilling pane's task folder, once found, and when it was last looked for. */
  private folders = new Map<string, { dir?: string; at: number }>();
  private looking = false;
  private readonly lookMs: number;

  constructor(opts: GrillOptions = {}) {
    this.roots = opts.roots ?? taskRootsFromEnv();
    this.lookMs = opts.lookMs ?? LOOK_MS;
  }

  open(ctx: Ctx): this {
    rooms.set(ctx, this);
    return this;
  }

  close(ctx: Ctx) {
    if (rooms.get(ctx) === this) rooms.delete(ctx);
  }

  /**
   * Gives each grilling pane its chair at its floor's meeting table as its desk (GRILL_CHAIRS): it keeps the
   * one it has, a newcomer takes the first free one. Whoever's desk changed goes in `pending`, to be sent.
   */
  seat(entries: Iterable<GrillEntry>, pending: Set<GrillEntry>) {
    const byFloor = new Map<string, GrillEntry[]>();
    for (const e of entries) if (!e.owl && isGrillName(e.origName)) byFloor.set(e.project, [...(byFloor.get(e.project) ?? []), e]);
    for (const [floor, list] of byFloor) {
      list.sort((a, b) => (a.info.createdAt ?? 0) - (b.info.createdAt ?? 0) || a.info.id.localeCompare(b.info.id));
      const kept = new Map<GrillEntry, string>();
      const taken = new Set<string>();
      for (const e of list) {
        const had = e.desks.get(floor);
        if (!had || !(GRILL_CHAIRS as readonly string[]).includes(had) || taken.has(had)) continue;
        kept.set(e, had);
        taken.add(had);
      }
      for (const e of list) {
        const chair = kept.get(e) ?? GRILL_CHAIRS.find((c) => !taken.has(c)) ?? '';
        if (chair) taken.add(chair);
        if (e.desks.get(floor) === chair && e.info.deskId === chair) continue;
        e.desks.set(floor, chair);
        e.info.deskId = chair;
        pending.add(e);
      }
    }
  }

  /** Looks again, with herdr's list and the office's employees. It never throws. */
  async update(agents: readonly HerdrAgent[], entries: Iterable<GrillEntry>): Promise<void> {
    const byPane = new Map(agents.map((a) => [a.pane_id, a]));
    const grills: Grill[] = [];
    const wanted: { paneId: string; label: string }[] = [];
    for (const e of entries) {
      const a = byPane.get(e.paneId);
      if (e.owl || !a || !isGrillName(e.origName)) continue;
      const label = (a.display_agent ?? '').trim();
      let folder = this.folders.get(e.paneId);
      // A folder found and since renamed or removed is looked for again (by 窗格ID, or by label).
      if (folder?.dir && !(await isDir(folder.dir))) this.folders.delete(e.paneId), (folder = undefined);
      if (!folder?.dir) wanted.push({ paneId: e.paneId, label });
      const done = !!folder?.dir && (await isFile(path.join(folder.dir, SPEC_FILE)));
      const chair = e.desks.get(e.project);
      grills.push({ workerId: e.info.id, floor: e.project, topic: label || e.info.topic || e.info.name, ...(chair ? { chair } : {}), done, boss: a.focused === true, since: e.info.createdAt ?? 0 });
    }
    for (const pane of this.folders.keys()) if (!byPane.has(pane)) this.folders.delete(pane);
    if (wanted.length && !this.looking) void this.find(wanted);
    grills.sort((a, b) => a.since - b.since);
    const v = createHash('sha256').update(JSON.stringify(grills)).digest('hex').slice(0, 16);
    this.current = { v, grills };
  }

  /** What the page asked for: the grilling panes as they stand, or that the page's version `v` still holds. */
  state(v?: string): GrillReply {
    return v && v === this.current.v ? { same: true } : this.current;
  }

  /** Looks for the task folders of the grilling panes that haven't one yet, each at most every LOOK_MS. */
  private async find(wanted: { paneId: string; label: string }[]) {
    const now = Date.now();
    const due = wanted.filter((w) => now - (this.folders.get(w.paneId)?.at ?? 0) >= this.lookMs);
    if (!due.length || !this.roots.length) return;
    this.looking = true;
    try {
      for (const w of due) this.folders.set(w.paneId, { at: now });
      for (const root of this.roots) {
        const dirs = await readdir(root, { withFileTypes: true }).catch(() => []);
        for (const d of dirs.filter((x) => x.isDirectory()).slice(0, MAX_DIRS)) {
          const dir = path.join(root, d.name);
          const pane = await readFile(path.join(dir, PANE_FILE), 'utf8').then((t) => t.trim(), () => '');
          for (const w of due) {
            const by = this.folders.get(w.paneId);
            if (by?.dir && pane !== w.paneId) continue;
            // Its own pane id wins over a name that matches; a folder another pane's id is in is that pane's.
            if (pane === w.paneId || (w.label && !pane && norm(d.name) === norm(w.label))) this.folders.set(w.paneId, { dir, at: now });
          }
        }
      }
    } finally {
      this.looking = false;
    }
  }
}

/** A folder is there. */
async function isDir(p: string): Promise<boolean> {
  return lstat(p).then((s) => s.isDirectory(), () => false);
}

/** A regular file (not a link) is there. */
async function isFile(p: string): Promise<boolean> {
  return lstat(p).then((s) => s.isFile(), () => false);
}

const OFF = new GrillRoom({ roots: [] });
