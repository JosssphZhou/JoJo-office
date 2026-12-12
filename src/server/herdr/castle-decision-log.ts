// An append-only receipt, never a rewrite of a question or manager's hand-back.
import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export interface DecisionRecord { time: string; id: string; title: string; decision: string; source: string }
const pending = new Map<string, Promise<void>>();
const MAX_BYTES = 16 * 1024 * 1024;

export class CastleDecisionLog {
  readonly file: string;
  constructor(file = process.env.AGENT_OFFICE_DECISION_LOG ?? '') {
    this.file = file ? path.resolve(file.startsWith('~/') ? os.homedir() + file.slice(1) : file) : '';
  }
  get on() { return !!this.file; }

  async ids(): Promise<Set<string>> {
    if (!this.on) return new Set();
    let fd;
    try { fd = await open(this.file, constants.O_RDONLY | constants.O_NOFOLLOW); }
    catch (err) { if ((err as NodeJS.ErrnoException).code === 'ENOENT') return new Set(); throw err; }
    try {
      const st = await fd.stat();
      if (!st.isFile() || st.size > MAX_BYTES) throw Error('invalid decision log');
      const ids = new Set<string>();
      for (const line of (await fd.readFile('utf8')).split('\n').filter(s => s.trim())) {
        const record = JSON.parse(line) as DecisionRecord;
        if (typeof record.id !== 'string') throw Error('invalid decision record');
        ids.add(record.id);
      }
      return ids;
    } finally { await fd.close(); }
  }

  /** Per-file serialization prevents two pages confirming the same item twice. */
  append(record: DecisionRecord, allowed: () => boolean): Promise<boolean> {
    if (!this.on) return Promise.resolve(false);
    const result = (pending.get(this.file) ?? Promise.resolve()).then(async () => {
      if ((await this.ids()).has(record.id)) return true;
      if (!allowed()) return false;
      const fd = await open(this.file, constants.O_WRONLY | constants.O_CREAT | constants.O_APPEND | constants.O_NOFOLLOW, 0o600);
      try {
        if (!(await fd.stat()).isFile()) throw Error('invalid decision log');
        if (!allowed()) return false;
        await fd.writeFile(JSON.stringify(record) + '\n', 'utf8');
        await fd.sync();
        return true;
      } finally { await fd.close(); }
    });
    const tail = result.then(() => {}, () => {});
    pending.set(this.file, tail);
    void tail.then(() => { if (pending.get(this.file) === tail) pending.delete(this.file); });
    return result;
  }
}
