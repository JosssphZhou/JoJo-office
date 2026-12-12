// What waits on the boss's decision, for the line before the castle's throne (shared/castle.ts): the managers'
// hand-backs whose first line says 状态：待决策 (read by boss-queue/decisions.ts, which keeps to the task folders
// and refuses links), and the numbered questions in the boss's question list (AGENT_OFFICE_BOSS_ASKS) above
// its 不再问 heading. Receipts in AGENT_OFFICE_DECISION_LOG remove decided items without editing a source.
// Nothing here reaches a browser but titles, opaque ids and, for someone in the castle, the text of one.

import { createHash } from 'node:crypto';
import { lstat, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MAX_DECISION_TEXT, type CastleDecision } from '../../shared/castle.js';
import { CastleDecisionLog } from './castle-decision-log.js';
import { decisionCard } from './castle-decision-card.js';
import { Decisions } from '../boss-queue/decisions.js';

const ASK_BYTES = 256 * 1024;
/** How much of a question goes in its title (the rest is in its text). */
const TITLE_CHARS = 18;
const expand = (p: string) => (p.startsWith('~/') ? os.homedir() + p.slice(1) : p);
const hash = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 24);

/** The questions still on the list: its numbered lines before the heading that starts what's no longer asked. */
export function asksIn(text: string): string[] {
  const out: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*不再问/.test(line)) break;
    const m = /^\s*\d+[.、]\s*(.+)$/.exec(line);
    if (m && !/^~~/.test(m[1])) out.push(m[1].trim());
  }
  return out;
}

/** A question's title: up to its first full stop or colon, and no longer than TITLE_CHARS. */
export function askTitle(text: string): string {
  const head = text.split(/[：:。（(]/)[0].trim() || text;
  const chars = [...head];
  return chars.length > TITLE_CHARS ? chars.slice(0, TITLE_CHARS).join('') + '…' : head;
}

export class CastleAsks {
  private decisions: Decisions;
  private asks = new Map<string, { text: string; since: number }>();
  private list: CastleDecision[] = [];
  readonly log = new CastleDecisionLog();
  private pending: Promise<unknown> = Promise.resolve();

  private serial<T>(run: () => Promise<T>): Promise<T> {
    const result = this.pending.then(run);
    this.pending = result.catch(() => {});
    return result;
  }

  constructor(
    roots = (process.env.AGENT_OFFICE_TASK_ROOTS ?? '').split(':'),
    private askFile = process.env.AGENT_OFFICE_BOSS_ASKS ?? '',
  ) {
    this.decisions = new Decisions(roots);
  }

  /** Reads both again; the line, the oldest first, the list's questions in their order after the hand-backs. */
  scan(): Promise<CastleDecision[]> { return this.serial(() => this.scanNow()); }

  private async scanNow(): Promise<CastleDecision[]> {
    const decided = await this.log.ids();
    const handbacks = await this.decisions.scan().catch(() => []);
    const asks = new Map<string, { text: string; since: number }>();
    if (this.askFile) {
      try {
        const file = expand(this.askFile);
        const st = await lstat(file);
        // They all date from the file's last change: a millisecond apart, so they line up in the list's order.
        if (st.isFile() && st.size <= ASK_BYTES) for (const [i, text] of asksIn(await readFile(file, 'utf8')).entries()) asks.set(hash(path.resolve(file) + '\n' + text), { text, since: st.mtimeMs + i });
      } catch {
        // no list: nothing asked
      }
    }
    this.asks = asks;
    this.list = [
      ...handbacks.flatMap((d) => (d.kind === 'decision' ? [{ id: `h-${d.file}`, title: `${d.project} ${d.task}`, from: 'handback' as const, since: d.since }] : [])),
      ...[...asks].map(([id, a]) => ({ id: `a-${id}`, title: askTitle(a.text), from: 'ask' as const, since: a.since })),
    ].filter(d => !decided.has(d.id));
    return this.list;
  }

  resolve(id: string, text: unknown, choice: unknown, allowed: () => boolean): Promise<boolean> {
    return this.serial(async () => {
      if (!this.log.on || !allowed()) return false;
      await this.scanNow();
      // A second click gets the existing receipt, but cannot append a second one.
      if ((await this.log.ids()).has(id)) return true;
      const doc = await this.document(id);
      if (!doc) return false;
      let decision = '';
      if (choice !== undefined) {
        const option = doc.options.find(o => o.id === choice);
        if (!option || text !== undefined) return false;
        decision = option.text;
      } else if (text !== undefined) {
        if (typeof text !== 'string' || text.length > MAX_DECISION_TEXT || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text)) return false;
        decision = text.trim();
      }
      return this.log.append({ time: new Date().toISOString(), id, title: doc.title, decision, source: doc.source }, allowed);
    });
  }

  current(): CastleDecision[] {
    return this.list;
  }

  /** The whole of one, by its id. */
  async document(id: string): Promise<{ title: string; body: string; source: string; waiting: string; options: import('../../shared/castle.js').DecisionOption[] } | undefined> {
    if (!this.list.some(d => d.id === id)) return;
    if (id.startsWith('h-')) {
      const doc = await this.decisions.document(id.slice(2));
      return doc && { title: doc.title.replace(' · ', ' '), body: doc.body, source: this.decisions.source(id.slice(2))!, ...decisionCard(doc.body, doc.title.split(' · ')[0]) };
    }
    const ask = this.asks.get(id.slice(2));
    return id.startsWith('a-') && ask ? { title: askTitle(ask.text), body: ask.text, source: path.resolve(expand(this.askFile)), ...decisionCard(ask.text, 'Main chat') } : undefined;
  }
}
