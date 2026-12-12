import { open } from 'node:fs/promises';
import type { TaskDispatch } from '../../shared/protocol/herdr.js';
import type { DispatchJudgement, DispatchJudgementSummary } from '../../shared/dispatch-judgement.js';
import { readJudgedDispatches } from '../dispatch-judgement/records.js';

/** Incremental, newline-delimited tail. Initial history is skipped; bursts drain three at a time. */
export class DispatchTail {
  private position = 0;
  private inode: number | undefined;
  private initial = true;
  private partial = '';
  private skipping = false;
  private pending: TaskDispatch[] = [];
  constructor(private file: string) {}
  async read(): Promise<TaskDispatch[]> {
    if (!this.file) return [];
    if (this.pending.length >= 3) return this.pending.splice(0, 3);
    try {
      const fd = await open(this.file, 'r');
      try {
        const stat = await fd.stat();
        if (this.initial) {
          this.initial = false;
          this.inode = stat.ino;
          this.position = stat.size;
          if (stat.size) {
            const last = Buffer.alloc(1);
            await fd.read(last, 0, 1, stat.size - 1);
            this.skipping = last[0] !== 10;
          }
        } else {
          if (stat.ino !== this.inode || stat.size < this.position) {
            this.position = 0; this.partial = ''; this.skipping = false; this.inode = stat.ino;
          }
          // Bound each read, but keep the offset so a busy log doesn't lose intermediate dispatches.
          const buffer = Buffer.alloc(Math.min(64 * 1024, stat.size - this.position));
          const { bytesRead } = await fd.read(buffer, 0, buffer.length, this.position);
          this.position += bytesRead;
          // Buffer partial UTF-8 bytes through latin1, then decode only complete lines.
          const parts = (this.partial + buffer.subarray(0, bytesRead).toString('latin1')).split('\n');
          this.partial = parts.pop() ?? '';
          for (const part of parts) {
            if (this.skipping) { this.skipping = false; continue; }
            try {
              const e = JSON.parse(Buffer.from(part, 'latin1').toString('utf8'));
              if (e.type !== 'dispatch' || typeof e.target !== 'string' || !e.target) continue;
              const ts = typeof e.ts === 'number' ? e.ts : Date.parse(e.ts);
              this.pending.push({ target: e.target, model: String(e.actual?.model ?? e.model ?? ''), task: String(e.task ?? ''), ts: Number.isFinite(ts) ? ts : Date.now(), executor: String(e.actual?.executor ?? e.executor ?? ''), ...(typeof e.run_id === 'string' && e.run_id ? { runId: e.run_id } : {}) });
            } catch { /* Ignore malformed complete records; retain unfinished records for the next read. */ }
          }
          if (this.partial.length > 1024 * 1024) { this.partial = ''; this.skipping = true; }
        }
      } finally { await fd.close(); }
    } catch (err) {
      // A log created after startup is new data, not historical data.
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') this.initial = false;
    }
    return this.pending.splice(0, 3);
  }
}

/** A `dispatch` line of azir's log, with what the staff card needs beyond what the slot machine shows. */
export type DispatchRecord = TaskDispatch & { id: string; effort?: string; judgement?: DispatchJudgement; recentJudgements?: DispatchJudgementSummary[] };

/** How much of the end of the log is read by default. */
const DEFAULT_TAIL = 64 * 1024;

/** The `dispatch` lines at the end of the log, oldest first, each with its id. */
export function readDispatches(file: string, tail = DEFAULT_TAIL): DispatchRecord[] {
  return readJudgedDispatches(file, tail);
}
