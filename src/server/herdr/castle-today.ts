// The boss's three things for today on the castle's board (shared/castle.ts): read from the file the main
// conversation writes each morning (AGENT_OFFICE_TODAY_FILE, `{"date":"2026-10-04","items":[{"text","done"}]}`),
// and ticked off or back on from the castle, written back whole (to a file beside it, then renamed over it, so
// the main conversation never reads half a file). Without the setting the board has no list.

import { randomUUID } from 'node:crypto';
import { lstat, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { TodayItem, TodayList } from '../../shared/castle.js';

const MAX_BYTES = 64 * 1024;
const MAX_ITEMS = 3;
const MAX_TEXT = 120;
// All boards backed by the same file share one read/modify/write queue in this process.
const pendingWrites = new Map<string, Promise<void>>();

/** Today's date where the office is, as the file writes it. */
export function today(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** The list in `text` if it's today's, else none (a list from another day, or not a list at all). */
export function todayFrom(text: string, date: string): TodayItem[] | null {
  try {
    const v = JSON.parse(text) as { date?: unknown; items?: unknown };
    if (v?.date !== date || !Array.isArray(v.items)) return null;
    return v.items
      .filter((i): i is { text: string; done?: unknown } => !!i && typeof i.text === 'string' && !!i.text.trim())
      .slice(0, MAX_ITEMS)
      .map((i) => ({ text: [...i.text.trim()].slice(0, MAX_TEXT).join(''), done: i.done === true }));
  } catch {
    return null;
  }
}

export class CastleToday {
  constructor(private file = process.env.AGENT_OFFICE_TODAY_FILE ?? '') {
    this.file = file.startsWith('~/') ? os.homedir() + file.slice(1) : file;
    if (this.file) this.file = path.resolve(this.file);
  }

  /** Whether there's a file to read at all (the boss's own office). */
  get on(): boolean {
    return !!this.file;
  }

  private async text(): Promise<string | undefined> {
    try {
      const st = await lstat(this.file);
      return st.isFile() && st.size <= MAX_BYTES ? await readFile(this.file, 'utf8') : undefined;
    } catch {
      return undefined;
    }
  }

  async read(now = new Date()): Promise<TodayList | null> {
    if (!this.on) return null;
    const date = today(now);
    const text = await this.text();
    return { date, items: text === undefined ? null : todayFrom(text, date) };
  }

  /**
   * Ticks item `index` of today's list off, or back on, in the file: everything else in it stays as it was.
   * The list as it is now, or undefined when there's no such item today.
   */
  async toggle(index: number, now = new Date()): Promise<TodayList | undefined> {
    if (!this.on || !Number.isInteger(index) || index < 0 || index >= MAX_ITEMS) return undefined;
    const result = (pendingWrites.get(this.file) ?? Promise.resolve()).then(() => this.toggleNow(index, now));
    // A failed save rejects its own caller, but must not poison the next operation.
    const pending = result.then(() => {}, () => {});
    pendingWrites.set(this.file, pending);
    void pending.then(() => {
      if (pendingWrites.get(this.file) === pending) pendingWrites.delete(this.file);
    });
    return result;
  }

  private async toggleNow(index: number, now: Date): Promise<TodayList | undefined> {
    const text = await this.text();
    const date = today(now);
    if (text === undefined || !todayFrom(text, date)?.[index]) return undefined;
    const whole = JSON.parse(text) as { items: { done?: boolean }[] };
    // The same item the board showed: the ones it skipped (empty) don't count.
    const shown = whole.items.filter((i) => !!i && typeof (i as { text?: unknown }).text === 'string' && !!(i as { text: string }).text.trim());
    shown[index].done = shown[index].done !== true;
    const tmp = `${this.file}.${process.pid}.${randomUUID()}.tmp`;
    try {
      await writeFile(tmp, JSON.stringify(whole, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
      await rename(tmp, this.file);
    } finally {
      await unlink(tmp).catch(() => {});
    }
    return { date, items: todayFrom(JSON.stringify(whole), date) };
  }
}
