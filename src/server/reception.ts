import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { NOTES_KEPT, NOTES_SHOWN, cleanNote, noteName, noteProblem, type GuestNote } from '../shared/reception.js';
import type { Ctx } from './office/context.js';

/**
 * The lobby's guestbook (shared/reception.ts): one for the whole office, saved in its .agent-office/reception.json
 * so a restart keeps it. Every note is cleaned and checked here, whoever wrote it, and only the newest
 * NOTES_KEPT are kept.
 */
export class Guestbook {
  private notes: GuestNote[] = [];
  private readonly file: string;

  constructor(dataDir: string) {
    this.file = path.join(dataDir, 'reception.json');
    this.load();
  }

  /** The newest notes, newest first, as the board shows them. */
  latest(n = NOTES_SHOWN): GuestNote[] {
    return this.notes.slice(0, n);
  }

  /** Writes `text` by `name` (a LAN visitor's when `visitor`): the note that went in, or why it didn't. */
  add(name: unknown, text: unknown, visitor = false, now = Date.now()): GuestNote | { error: 'empty' | 'long' } {
    const clean = cleanNote(text);
    const problem = noteProblem(clean);
    if (problem) return { error: problem };
    const note: GuestNote = { id: randomBytes(6).toString('hex'), name: noteName(name), text: clean, at: now, ...(visitor ? { visitor: true as const } : {}) };
    this.notes = [note, ...this.notes].slice(0, NOTES_KEPT);
    this.save();
    return note;
  }

  private load() {
    let saved: unknown;
    try {
      saved = JSON.parse(readFileSync(this.file, 'utf8'));
    } catch {
      return; // none yet, or a broken file: an empty book
    }
    if (!Array.isArray(saved)) return;
    const notes: GuestNote[] = [];
    for (const raw of saved as Partial<GuestNote>[]) {
      if (!raw || typeof raw !== 'object' || typeof raw.at !== 'number' || !Number.isFinite(raw.at)) continue;
      // What's on disk goes through the same checks as what comes in, in case the file was edited by hand.
      const text = cleanNote(raw.text);
      if (noteProblem(text)) continue;
      notes.push({ id: typeof raw.id === 'string' ? raw.id.slice(0, 16) : randomBytes(6).toString('hex'), name: noteName(raw.name), text, at: raw.at, ...(raw.visitor === true ? { visitor: true as const } : {}) });
    }
    this.notes = notes.sort((a, b) => b.at - a.at).slice(0, NOTES_KEPT);
  }

  private save() {
    try {
      writeFileSync(this.file, JSON.stringify(this.notes, null, 2), { mode: 0o600 });
    } catch {
      // disk issues shouldn't take the office down
    }
  }
}

const books = new WeakMap<Ctx, Guestbook>();
/** The office's guestbook, made the first time it's wanted. */
export function guestbookOf(ctx: Ctx): Guestbook {
  let book = books.get(ctx);
  if (!book) books.set(ctx, (book = new Guestbook(ctx.cfg.dataDir)));
  return book;
}
