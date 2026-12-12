// The reviews in the task folders, for the meeting room (meeting-room.ts): each folder's review files
// put together into reviews, with their rounds, verdicts and what blocks delivery (meeting-files.ts
// reads the names and the reports). Only the folders under the task roots are looked in, never through
// a link, and of a file only its name, when it was written and its first few KB. Every read waits its
// turn on the disk without holding up the office: a busy machine makes the room a little late, not the
// floor.

import { createHash } from 'node:crypto';
import type { Dirent } from 'node:fs';
import { lstat, open, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import type { ReviewRound } from '../../shared/meeting-room.js';
import { realish } from './deliverables.js';
import { blockingIssues, briefTitle, namedBriefs, taskFile, verdictOf, type TaskFile } from './meeting-files.js';

/** A task file in a folder: what it is, its name there as the disk has it, and when it was last written. */
export interface FileInfo extends TaskFile {
  name: string;
  at: number;
  size: number;
}

/** A review as its folder has it, before anyone is sat in it. */
export interface Review {
  id: string;
  dir: string;
  /** The item under review ('' when the folder has just the one). */
  key: string;
  /** The task folder's name, and what is under review in a line. */
  task: string;
  title: string;
  rounds: ReviewRound[];
  /** The task briefs its review briefs name. */
  named: Set<string>;
  /** Its briefs, reports and rework briefs. */
  files: FileInfo[];
  /** Every task file in its folder: the folder's own brief and handoff and the developers' briefs are among them. */
  folder: readonly FileInfo[];
  /** When it last moved: its newest brief, report or rework brief. */
  at: number;
}

const HEAD_BYTES = 8 * 1024;
/** How often the roots are walked for folders that changed, and how lately one must have. */
const WALK_MS = 30_000;
const FRESH = 48 * 3600_000;
/** How often a folder that has a review in it is listed again though nothing was added to it: a report written over in place shows up within this. */
const RELIST_MS = 60_000;
const WALK_DEPTH = 3;
const MAX_DIRS = 4000;
/** How many folders are looked in at once. */
const AT_ONCE = 12;

const nfc = (s: string): string => s.normalize('NFC');

/** `fn` over `items`, a few at a time, in order. */
async function each<T, R>(items: readonly T[], fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(AT_ONCE, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}

/** When a folder last changed, or undefined when it isn't one: the folder itself, not something it links to. */
async function changedAt(dir: string): Promise<number | undefined> {
  try {
    const st = await lstat(dir);
    return st.isDirectory() ? st.mtimeMs : undefined;
  } catch {
    return undefined;
  }
}

export class ReviewFolders {
  readonly roots: string[];
  /** The start of each report and brief read so far, and the size and time it had then. */
  private heads = new Map<string, { stamp: string; text: string }>();
  /** Each folder listed: when it had last changed then, its task files, and when (by the clock) it was listed. */
  private listed = new Map<string, { stamp: number; files: FileInfo[]; reviews: boolean; at: number }>();
  /** The folders under the roots that changed lately, each with when, as the last walk found them. */
  private fresh = new Map<string, number>();
  private walkedAt = 0;

  constructor(
    roots: readonly string[],
    /** The office's clock (not a replayed moment): how often the folders are walked and listed goes by it. */
    private readonly clock: () => number,
  ) {
    this.roots = roots.filter(Boolean).map((r) => realish(r));
  }

  /** The folder a file is in and its name there, when it is `<root>/…/<folder>/<file>` in one of the roots. Anything else isn't a task file here. */
  place(file: string): { dir: string; name: string } | undefined {
    const real = realish(file);
    for (const root of this.roots) {
      const rel = path.relative(root, real).split(path.sep);
      if (rel.length < 2 || rel.some((part) => !part || part === '..') || path.isAbsolute(rel[0])) continue;
      return { dir: path.join(root, ...rel.slice(0, -1)), name: nfc(rel[rel.length - 1]) };
    }
    return undefined;
  }

  /** `<root>/<project>/任务/<task>/…` is a project manager's folder: the project's name, for the floor its reviews are on. */
  projectOf(dir: string): string | undefined {
    for (const root of this.roots) {
      const rel = path.relative(root, dir).split(path.sep);
      if (rel.length >= 3 && rel[1] === '任务' && !rel.includes('..')) return nfc(rel[0]);
    }
    return undefined;
  }

  /** Walks the roots, every so often, for the folders that changed in the two days before `now`. */
  private async walkRoots(now: number): Promise<void> {
    if (this.walkedAt && this.clock() - this.walkedAt < WALK_MS) return;
    this.walkedAt = this.clock();
    const found = new Map<string, number>();
    let seen = 0;
    const walk = async (dir: string, depth: number): Promise<void> => {
      let entries: Dirent[];
      try {
        entries = await readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      // A link isn't a folder to these: what it points at is somewhere else.
      const subs = entries.filter((e) => e.isDirectory() && !e.name.startsWith('.') && ++seen <= MAX_DIRS).map((e) => path.join(dir, e.name));
      await each(subs, async (sub) => {
        try {
          const at = (await stat(sub)).mtimeMs;
          if (at >= now - FRESH) found.set(sub, at);
        } catch {
          return;
        }
        if (depth + 1 < WALK_DEPTH) await walk(sub, depth + 1);
      });
    };
    for (const root of this.roots) await walk(root, 0);
    this.fresh = found;
  }

  /** The start of a file, read again only when it changed. */
  private async head(file: string, info: FileInfo): Promise<string> {
    const stamp = `${info.size}:${info.at}`;
    const had = this.heads.get(file);
    if (had?.stamp === stamp) return had.text;
    let out = '';
    try {
      const fd = await open(file, 'r');
      try {
        const buf = Buffer.alloc(Math.min(info.size, HEAD_BYTES));
        const { bytesRead } = await fd.read(buf, 0, buf.length, 0);
        out = buf.subarray(0, bytesRead).toString('utf8');
      } finally {
        await fd.close();
      }
    } catch {
      // gone since it was listed
    }
    this.heads.set(file, { stamp, text: out });
    return out;
  }

  /**
   * The reviews as they stood at `now`: in the folders that changed lately, and in `also` (the folders
   * the open panes were sent briefs in, however old). A file written after `now` isn't there yet.
   *
   * The folders someone is working in, and the ones with a review in them, are looked at every time;
   * the rest only when the roots are walked, since a folder with no review in it gets one by a file
   * being added, which the walk sees.
   */
  async scan(now: number, also: Iterable<string>): Promise<Review[]> {
    await this.walkRoots(now);
    const close = new Set(also);
    // One that hasn't changed for two days and has nobody working in it is let go: its reviews are long over.
    for (const [dir, had] of this.listed) if (had.reviews && this.fresh.has(dir)) close.add(dir);
    const dirs = [...new Set([...this.fresh.keys(), ...close])].sort();
    const reviews = (
      await each(dirs, async (dir) => {
        const stamp = close.has(dir) ? await changedAt(dir) : this.fresh.get(dir);
        return stamp === undefined ? [] : this.reviewsIn(dir, stamp, now);
      })
    ).flat();
    // What isn't looked at any more isn't kept either.
    const kept = new Set(reviews.flatMap((r) => r.files.map((f) => path.join(r.dir, f.name))));
    for (const file of this.heads.keys()) if (!kept.has(file)) this.heads.delete(file);
    const all = new Set(dirs);
    for (const dir of this.listed.keys()) if (!all.has(dir)) this.listed.delete(dir);
    return reviews;
  }

  /** The reviews in `dir`, which last changed at `stamp`: listed again when it has changed since, or (having a review in it) every so often. */
  private async reviewsIn(dir: string, stamp: number, now: number): Promise<Review[]> {
    let had = this.listed.get(dir);
    if (!had || had.stamp !== stamp || (had.reviews && this.clock() - had.at >= RELIST_MS)) {
      let names: string[];
      try {
        names = await readdir(dir);
      } catch {
        this.listed.delete(dir);
        return [];
      }
      const files: FileInfo[] = [];
      for (const name of names) {
        const f = taskFile(nfc(name));
        if (!f) continue;
        try {
          // A file that is itself a link is left out: nothing is read through one.
          const st = await lstat(path.join(dir, name));
          if (st.isFile() && st.mtimeMs <= now) files.push({ ...f, name, at: st.mtimeMs, size: st.size });
        } catch {
          // gone since it was listed
        }
      }
      had = { stamp, files, reviews: files.some((f) => f.kind === 'brief' || f.kind === 'report'), at: this.clock() };
      this.listed.set(dir, had);
    }
    const { files } = had;
    const reviews: Review[] = [];
    for (const key of new Set(files.filter((f) => f.kind === 'brief' || f.kind === 'report').map((f) => f.key))) reviews.push(await this.review(dir, key, files));
    return reviews;
  }

  private async review(dir: string, key: string, folder: readonly FileInfo[]): Promise<Review> {
    const files = folder.filter((f) => f.key === key && (f.kind === 'brief' || f.kind === 'report' || f.kind === 'rework'));
    const rounds: ReviewRound[] = [];
    for (const n of [...new Set(files.filter((f) => f.kind !== 'rework').map((f) => f.round))].sort((a, b) => a - b)) {
      const brief = files.find((f) => f.kind === 'brief' && f.round === n);
      const report = files.find((f) => f.kind === 'report' && f.round === n);
      const round: ReviewRound = { n, issues: [], issueCount: 0, rework: files.some((f) => f.kind === 'rework' && f.round === n) };
      if (brief) round.briefAt = brief.at;
      if (report) {
        const top = await this.head(path.join(dir, report.name), report);
        round.reportAt = report.at;
        const verdict = verdictOf(top);
        if (verdict) round.verdict = verdict;
        // What a report that passed lists under the same headings are its checks, not problems.
        if (verdict !== 'pass') {
          const found = blockingIssues(top);
          round.issues = found.issues;
          round.issueCount = found.count;
        }
      }
      rounds.push(round);
    }
    const briefs = files.filter((f) => f.kind === 'brief').sort((a, b) => a.round - b.round);
    const named = new Set<string>();
    let title: string | undefined;
    for (const b of briefs) {
      const top = await this.head(path.join(dir, b.name), b);
      for (const n of namedBriefs(top)) named.add(n);
      if (b === briefs[briefs.length - 1]) title = briefTitle(top);
    }
    const task = nfc(path.basename(dir));
    return {
      id: createHash('sha256').update(`${dir}\n${key}`).digest('hex').slice(0, 16),
      dir,
      key,
      task,
      title: title ?? (/^\d+$/.test(key) ? `#${key}` : key || task),
      rounds,
      named,
      files,
      folder,
      at: Math.max(0, ...files.map((f) => f.at)),
    };
  }
}
