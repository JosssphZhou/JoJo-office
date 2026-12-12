// Which brief each open pane was sent, for the meeting room (meeting-room.ts). Two files of a
// dispatcher's say: its book of the panes still at work (AGENT_OFFICE_DISPATCH_BOOK, a JSON object keyed
// by name; herdr-dispatch-watch writes one) and its log of the notices it sent when one finished
// (AGENT_OFFICE_DISPATCH_INBOX, a JSON object per line with `pane_id`, `name` and `taskfile`). The book
// drops a pane the moment it finishes, and a developer always finishes before its review is sent out,
// so it takes the log to seat the two together.

import { closeSync, fstatSync, openSync, readFileSync, readSync, statSync } from 'node:fs';
import type { HerdrAgent } from './mapping.js';

/** A pane and the brief it was sent, with the pane that sent it. */
export interface PaneLink {
  paneId: string;
  name: string;
  session?: string;
  taskfile: string;
  dispatcher?: string;
}

/** How much of the end of the notices is read: the panes still open were sent their briefs lately. */
const INBOX_TAIL = 1024 * 1024;

const text = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);
const stampOf = (file: string): string => {
  try {
    const st = statSync(file);
    return `${st.size}:${st.mtimeMs}`;
  } catch {
    return '';
  }
};

export class PaneLinks {
  private cache = { book: { stamp: '', list: [] as PaneLink[] }, inbox: { stamp: '', list: [] as PaneLink[] } };

  constructor(
    private readonly book: string,
    private readonly inbox: string,
  ) {}

  /** The panes the book has, read again only when the file changed. */
  private registered(): PaneLink[] {
    const c = this.cache.book;
    if (!this.book) return c.list;
    const stamp = stampOf(this.book);
    if (stamp === c.stamp) return c.list;
    c.stamp = stamp;
    try {
      const parsed = JSON.parse(readFileSync(this.book, 'utf8'));
      c.list = Object.values(parsed && typeof parsed === 'object' ? parsed : {}).flatMap((r: any) => {
        const paneId = text(r?.pane_id);
        const taskfile = text(r?.taskfile);
        return paneId && taskfile ? [{ paneId, name: text(r.name) ?? '', session: text(r.session_id), taskfile, dispatcher: text(r.notify_target) }] : [];
      });
    } catch {
      c.list = [];
    }
    return c.list;
  }

  /** The panes the notices name, each by its latest notice: the end of the log, read again only when it grew. */
  private finished(): PaneLink[] {
    const c = this.cache.inbox;
    if (!this.inbox) return c.list;
    const stamp = stampOf(this.inbox);
    if (stamp === c.stamp) return c.list;
    c.stamp = stamp;
    const byPane = new Map<string, PaneLink>();
    try {
      const fd = openSync(this.inbox, 'r');
      try {
        const size = fstatSync(fd).size;
        const len = Math.min(size, INBOX_TAIL);
        const buf = Buffer.alloc(len);
        readSync(fd, buf, 0, len, size - len);
        for (const line of buf.toString('utf8').split('\n')) {
          if (!line.includes('"taskfile"')) continue;
          try {
            const r = JSON.parse(line);
            const paneId = text(r?.pane_id);
            const taskfile = text(r?.taskfile);
            const name = text(r?.name);
            if (paneId && taskfile && name) byPane.set(paneId, { paneId, name, taskfile, dispatcher: text(r.notify_target) });
          } catch {
            // a line cut off by where the read started
          }
        }
      } finally {
        closeSync(fd);
      }
    } catch {
      // no log: nobody has finished that the room can tell
    }
    c.list = [...byPane.values()];
    return c.list;
  }

  /**
   * The brief each open pane was sent, by pane id. The book's word comes first, and a pane the book has
   * under another session isn't that task's any more; a notice counts for the pane it names only while
   * that pane still goes by the same name.
   */
  of(agents: readonly HerdrAgent[]): Map<string, PaneLink> {
    const out = new Map<string, PaneLink>();
    const book = this.registered();
    const done = this.finished();
    for (const a of agents) {
      const session = text(a.agent_session?.value);
      const inBook = book.filter((r) => r.paneId === a.pane_id);
      const link = inBook.length ? inBook.find((r) => !r.session || r.session === session) : done.find((r) => r.paneId === a.pane_id && r.name === (a.name ?? ''));
      if (link) out.set(a.pane_id, link);
    }
    return out;
  }
}
