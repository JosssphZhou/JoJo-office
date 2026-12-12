import { BREAKER_MS } from '../petmood/director.js';
import { isDecisionId } from '../../shared/castle.js';
import type { WorkerInfo } from '../../shared/protocol.js';
import type { AskFirst, Waiter } from './ask.js';

export type { AskFirst, Waiter } from './ask.js';

// Who to answer first, floor by floor. Every few seconds this looks at who has a hand up on each floor.
// When two or more do and that set of people is new, it asks the model once; a pick it is sure of goes
// out to the floor, and anything else (unsure, no key, no answer) leaves the floor without one, so N goes
// in the order the hands went up as it always has.

/** How often the floors are looked at. */
export const POLL_MS = 5_000;
/** At or over this, the model's pick is shown. */
export const MIN_CONFIDENCE = 0.7;
/** After this many failures in a row the model is left alone for BREAKER_MS (the pets' pause). */
const FAILURES = 3;

export interface WatchedFloor {
  id: string;
  /** Everyone at a desk there, as the page has them. */
  workers(): WorkerInfo[];
}

export interface WaitingFirstEnv {
  floors(): WatchedFloor[];
  /** The floor's pick changed: a worker's id, or null for none. */
  send(floorId: string, workerId: string | null): void;
}

export interface WaitingFirstOptions {
  ask: AskFirst;
  now?: () => number;
  log?: (line: string) => void;
}

const DUTY = { dev: '开发', rework: '开发', review: '审查' } as const;

/** A worker as the model reads it: the name and task over its head, its duty and its wait. */
function waiterOf(w: WorkerInfo, key: string, now: number): Waiter {
  const task = w.staff?.task?.name || w.headLabel?.task || undefined;
  const duty = w.duty && DUTY[w.duty];
  return { key, name: w.headLabel?.name || w.topic || w.name, ...(task ? { task } : {}), ...(duty ? { duty } : {}), waitedMin: Math.max(0, Math.floor((now - (w.waitingSince ?? now)) / 60_000)) };
}

export class WaitingFirst {
  private readonly ask: AskFirst;
  private readonly now: () => number;
  private readonly log: (line: string) => void;
  /** Per floor: the set of raised hands last asked about (sorted ids), and the pick shown for it. */
  private asked = new Map<string, string>();
  private picks = new Map<string, string>();
  private timer?: NodeJS.Timeout;
  private polling = false;
  private failures = 0;
  private pausedUntil = 0;
  private down = false;
  private keyless = false;

  constructor(
    private env: WaitingFirstEnv,
    options: WaitingFirstOptions,
  ) {
    this.ask = options.ask;
    this.now = options.now ?? Date.now;
    this.log = options.log ?? ((line) => console.log(`agent-office: ${line}`));
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => void this.poll(), POLL_MS);
    this.timer.unref();
  }

  stop() {
    clearInterval(this.timer);
  }

  /** The worker to answer first on a floor, or null. */
  first(floorId: string): string | null {
    return this.picks.get(floorId) ?? null;
  }

  async poll(): Promise<void> {
    if (this.polling) return;
    this.polling = true;
    try {
      for (const floor of this.env.floors()) await this.look(floor);
    } finally {
      this.polling = false;
    }
  }

  private raised(floor: WatchedFloor): WorkerInfo[] {
    // The castle's decisions stand in line as workers, but nobody is behind them to answer first.
    return floor.workers().filter((w) => w.status === 'needs_input' && !isDecisionId(w.id));
  }

  private async look(floor: WatchedFloor) {
    const hands = this.raised(floor);
    const set = hands.map((w) => w.id).sort().join(',');
    if (hands.length < 2) {
      this.asked.delete(floor.id);
      return this.show(floor.id, null);
    }
    // The same people with their hands up: asked about already.
    if (this.asked.get(floor.id) === set) return;
    // Someone joined or left: what was said about the old set no longer holds once this is answered.
    if (this.now() < this.pausedUntil) return this.show(floor.id, null);
    this.asked.set(floor.id, set);
    const now = this.now();
    const order = [...hands].sort((a, b) => (a.waitingSince ?? now) - (b.waitingSince ?? now) || a.id.localeCompare(b.id));
    const waiters = order.map((w, i) => waiterOf(w, String.fromCharCode(65 + i), now));
    const started = Date.now();
    try {
      const answer = await this.ask(waiters);
      this.failures = 0;
      if (this.down) this.log('waiting-first model is back');
      this.down = false;
      if (!answer) {
        this.show(floor.id, null);
        if (!this.keyless) this.log('waiting-first: no API key, so nobody is badged and N goes in the order hands went up');
        this.keyless = true;
        return;
      }
      // The hands changed while it was thinking: the next look asks about the new set.
      if (this.raised(floor).map((w) => w.id).sort().join(',') !== set) return void this.asked.delete(floor.id);
      const pick = order[waiters.findIndex((w) => w.key === answer.choice)];
      const sure = answer.confidence >= MIN_CONFIDENCE;
      this.log(`waiting-first (${floor.id}) ${Date.now() - started}ms ${hands.length} raised, ${answer.choice} ${answer.confidence}${sure ? '' : ' (unsure, no badge)'}${answer.cost !== undefined ? ` ($${answer.cost.toFixed(5)})` : ''}`);
      this.show(floor.id, sure && pick ? pick.id : null);
    } catch (err) {
      this.show(floor.id, null);
      if (++this.failures >= FAILURES) {
        this.pausedUntil = this.now() + BREAKER_MS;
        this.failures = 0;
        if (!this.down) this.log(`waiting-first model isn't answering (${(err as Error).message}); N goes in the order hands went up, and it is asked again in ${BREAKER_MS / 60_000} minutes`);
        this.down = true;
      }
    }
  }

  private show(floorId: string, workerId: string | null) {
    if ((this.picks.get(floorId) ?? null) === workerId) return;
    if (workerId) this.picks.set(floorId, workerId);
    else this.picks.delete(floorId);
    this.env.send(floorId, workerId);
  }
}
