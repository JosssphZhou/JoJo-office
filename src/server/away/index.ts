import type { AwayState, AwayStatus } from '../../shared/away.js';
import type { Ctx } from '../office/context.js';
import type { AwayView } from '../../shared/protocol/away.js';
import { awayConfig } from './config.js';
import { readStatus, writeStatus } from './file.js';
import { readHidIdle } from './idle.js';
import { automationMark } from './automation.js';

export interface AwayOptions {
  env?: NodeJS.ProcessEnv;
  now?: () => number;
  readIdle?: () => Promise<number>;
  /** Tests can drive the same polling callback without waiting ten seconds. */
  every?: (tick: () => Promise<void>, ms: number) => () => void;
  log?: (line: string) => void;
}
const active = new WeakMap<Ctx, Away>();
export const awaySource = (ctx: Ctx) => active.get(ctx);
const MINUTE = 60_000;

export class Away {
  private current: AwayStatus;
  private stopped = false;
  private reading = false;
  private wasIdle = false;
  private stopTimer: () => void;
  private now: () => number;
  private log: (line: string) => void;
  constructor(private ctx: Ctx, private file: string, readonly name: string, options: AwayOptions, markFile: string) {
    this.now = options.now ?? Date.now;
    this.log = options.log ?? console.warn;
    this.current = readStatus(file) ?? { state: 'here', since: this.now(), until: null, source: 'office' };
    writeStatus(file, this.current);
    const readIdle = options.readIdle ?? readHidIdle;
    const isAutomating = automationMark(markFile, this.log);
    const tick = async () => {
      if (this.stopped || this.reading) return;
      this.reading = true;
      const before = this.current;
      try {
        const ms = await readIdle();
        if (this.stopped || before !== this.current) return;
        if (!Number.isFinite(ms) || ms < 0) throw new Error('invalid idle time');
        const ignoreInput = this.current.state !== 'here' && isAutomating(this.now());
        if (ms > 2 * MINUTE) this.wasIdle = true;
        if (!ignoreInput && this.current.state !== 'here' && this.wasIdle && ms < 5000) this.change('here', null, 'idle');
        // Away since the last touch of the keyboard or mouse, not since the 15 minutes ran out (but not before the last return).
        else if (this.current.state === 'here' && ms > 15 * MINUTE) this.change('idle', null, 'idle', Math.max(this.current.since, this.now() - ms));
        if (ms < 5000 && !ignoreInput) this.wasIdle = false;
      } catch { this.log('agent-office: away idle check failed; retrying in 10 seconds'); }
      finally { this.reading = false; }
    };
    this.stopTimer = options.every ? options.every(tick, 10_000) : (() => {
      const timer = setInterval(() => void tick(), 10_000);
      timer.unref();
      return () => clearInterval(timer);
    })();
  }
  status(): AwayStatus { return { ...this.current }; }
  /** What browsers are told (see AwayShown): the state and its times, nothing of where it came from. */
  view(): AwayView { const { state, since, until } = this.current; return { name: this.name, status: { state, since, until } }; }
  change(state: AwayState, minutes: number | null, source: AwayStatus['source'] = 'office', since?: number): void {
    if (this.stopped || state === this.current.state) return;
    const now = this.now();
    const next: AwayStatus = { state, since: since ?? now, until: minutes === null ? null : now + minutes * MINUTE, source };
    try { writeStatus(this.file, next); }
    catch { this.log('agent-office: away state write failed; keeping previous state'); return; }
    this.current = next;
    if (source === 'office' || state === 'here') this.wasIdle = false;
    this.ctx.broadcast({ t: 'away', ...this.view() });
  }
  stop() { this.stopped = true; this.stopTimer(); }
}

export function startAway(ctx: Ctx, options: AwayOptions = {}): () => void {
  const config = awayConfig(options.env);
  if (!config) return () => {};
  let away: Away;
  try { away = new Away(ctx, config.file, config.name, options, config.automation); }
  catch {
    (options.log ?? console.warn)('agent-office: away state unavailable; feature disabled, file left unchanged');
    return () => {};
  }
  active.set(ctx, away);
  return () => { away.stop(); active.delete(ctx); };
}
