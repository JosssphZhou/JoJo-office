// What a robot keeps of the last read of a source (GitHub, Linear): the rows for a few minutes, so that
// a page asking again costs nothing, and the last good rows when the source can't be read, so that a
// rate limit shows older rows with their age instead of an error.
import type { ReadError } from '../../shared/boardbots.js';

/** Why a read failed. `no-gh` and `signed-out` mean the source isn't connected on this machine. */
export type FailKind = ReadError | 'no-gh' | 'signed-out';

export class SourceError extends Error {
  constructor(readonly kind: FailKind, message = kind) {
    super(message);
  }
}

export type Got<T> =
  | { ok: true; value: T; readAt: number; stale?: boolean; error?: ReadError }
  | { ok: false; kind: FailKind };

interface Entry<T> {
  value?: T;
  readAt: number;
  failed?: { kind: FailKind; retryAt: number };
  busy?: Promise<void>;
}

export interface KeptOptions {
  /** How long a good read is used as it is. */
  ttl: number;
  /** How long after a failed read the source is left alone, unless it was a rate limit (then `ttl`). */
  retry: number;
  now?: () => number;
}

export class Kept<T> {
  private entries = new Map<string, Entry<T>>();
  constructor(private o: KeptOptions) {}

  private now() {
    return (this.o.now ?? Date.now)();
  }

  private answer(e: Entry<T>): Got<T> {
    if (e.failed) {
      if (e.value === undefined) return { ok: false, kind: e.failed.kind };
      return { ok: true, value: e.value, readAt: e.readAt, stale: true, error: e.failed.kind === 'rate-limit' ? 'rate-limit' : 'failed' };
    }
    return { ok: true, value: e.value as T, readAt: e.readAt };
  }

  async get(key: string, load: () => Promise<T>): Promise<Got<T>> {
    const e = this.entries.get(key) ?? { readAt: 0 };
    this.entries.set(key, e);
    const now = this.now();
    if (e.busy) {
      await e.busy;
      return this.answer(e);
    }
    const fresh = e.failed ? now < e.failed.retryAt : e.value !== undefined && now - e.readAt < this.o.ttl;
    if (fresh) return this.answer(e);
    e.busy = (async () => {
      try {
        e.value = await load();
        e.readAt = this.now();
        e.failed = undefined;
      } catch (err) {
        const kind: FailKind = err instanceof SourceError ? err.kind : 'failed';
        e.failed = { kind, retryAt: this.now() + (kind === 'rate-limit' ? this.o.ttl : this.o.retry) };
      }
    })();
    try {
      await e.busy;
    } finally {
      e.busy = undefined;
    }
    return this.answer(e);
  }
}
