import { DESK_BY_ID, LOFT } from '../../shared/layout.js';
import { FEELING_TTL_MS, type CatOrderAct, type DogOrderAct, type PetFeeling } from '../../shared/petmood.js';
import type { Area } from '../../shared/pets.js';
import type { PeerInfo, ServerMsg, WorkerInfo } from '../../shared/protocol.js';
import { isAsleep } from '../../shared/status.js';
import { AWAY_MS, EventLog, LONG_WAIT_MS, signatureOf, triggerOf, type OfficeFacts } from './facts.js';
import { CACHE_MS, PetMoodCache } from './cache.js';
import type { AskJev, PetVerdict, Verdict } from './jev.js';
import { PetMoodUsage } from './usage.js';
import type { PetOrder } from './order.js';
import { placesFor, targetOf, type PlaceEnv } from './places.js';

// The office's JEV decides how 不理 and 卡皮 feel. This watches the floor (workers waiting, tasks coming
// back, merges, red tests, a quiet office, the boss away), asks JEV every few minutes and whenever one of
// those happens, and tells the pets (Dog.direct, Cat.direct). It never makes a pet wait: when JEV is off,
// slow, over its budget or wrong, the pets go on with their own day. A new `needs_input` still sends the
// dog barking (Dog.onWorker), and a pat still comes first; this only decides what they do in between.

/** How often the floor is looked at. */
export const POLL_MS = 20_000;
/** Never ask more often than this, however much happens. */
export const MIN_GAP_MS = 60_000;
/** Ask at least this often (the answer is reused when nothing has changed). */
export const ROUTINE_MS = 5 * 60_000;
export const UNWATCHED_ROUTINE_MS = 30 * 60_000;
/** An answer for a state of the office is kept this long. */
export { CACHE_MS } from './cache.js';
/** At most this many questions an hour, per floor. */
export const MAX_PER_HOUR = 30;
/** Below this, JEV isn't sure enough of a pet's mood to act on it. */
export const MIN_CONFIDENCE = 0.25;
/** After this many failures in a row JEV is left alone for BREAKER_MS. */
const FAILURES = 3;
export const BREAKER_MS = 10 * 60_000;

export interface PetMoodEnv {
  floorId: string;
  dataDir?: string;
  /** How many rows the floor's back office is built out (see WING). */
  wing(): number;
  workers(): WorkerInfo[];
  people(): PeerInfo[];
  dog: { direct(o: PetOrder<DogOrderAct>): boolean; setFeeling(f?: PetFeeling): void };
  cat: { direct(o: PetOrder<CatOrderAct>): boolean; setFeeling(f?: PetFeeling): void };
  stay?: Area;
}

export interface PetMoodOptions {
  ask: AskJev;
  cache?: PetMoodCache;
  bossHere?: () => boolean;
  now?: () => number;
  /** Where the one-line notes go (a decision, JEV going away or coming back). */
  log?: (line: string) => void;
}

export class PetMoods {
  private readonly ask: AskJev;
  private readonly now: () => number;
  private readonly log: (line: string) => void;
  private readonly events = new EventLog();
  private timer?: NodeJS.Timeout;
  private clearTimer?: NodeJS.Timeout;
  private stopped = false;
  private asking = false;

  private lastStatus = new Map<string, { status: string; stage?: string }>();
  private waitSeen = new Map<string, number>();
  private longWaiters = new Set<string>();
  private redTests = new Set<string>();
  private lastWorkingAt: number;
  private lastPeerAt: number;
  /** Something happened that is worth asking about now. */
  private pending = false;

  private readonly cache: PetMoodCache;
  private readonly usage: PetMoodUsage;
  private lastVerdict?: string;
  private asked: number[] = [];
  private lastAskAt = 0;
  private lastConsiderAt = 0;
  private unwatched = false;
  private readonly bossHere: () => boolean;
  private lastApplied?: { sig: string; at: number };
  private failures = 0;
  private pausedUntil = 0;
  private down = false;

  constructor(
    private env: PetMoodEnv,
    options: PetMoodOptions,
  ) {
    this.ask = options.ask;
    this.bossHere = options.bossHere ?? (() => true);
    this.cache = options.cache ?? new PetMoodCache();
    this.usage = new PetMoodUsage(env.dataDir);
    this.now = options.now ?? Date.now;
    this.log = options.log ?? ((line) => console.log(`agent-office: ${line}`));
    this.lastWorkingAt = this.lastPeerAt = this.now();
    this.cache.attach(env.dataDir, this.now());
  }

  start() {
    if (this.timer || this.stopped) return;
    this.timer = setInterval(() => void this.poll(), POLL_MS);
    this.timer.unref();
  }

  stop() {
    this.stopped = true;
    clearInterval(this.timer);
    clearTimeout(this.clearTimer);
  }

  // ---- What happens ---------------------------------------------------------------------------

  /** A pull request merged on this floor (the gong), or somewhere in the building. */
  noteMerged() {
    this.events.note('merged', this.now());
    this.pending = true;
  }

  /** What the building says to every browser: a merge, or a worker's tests turning red. */
  noteMessage(msg: ServerMsg) {
    if (msg.t === 'merge.celebrate') return this.noteMerged();
    if (msg.t !== 'tests.state') return;
    if (msg.state === 'passed') return void this.redTests.delete(msg.workerId);
    // Red tests are announced again every few seconds; they count once.
    if (this.redTests.has(msg.workerId)) return;
    this.redTests.add(msg.workerId);
    this.events.note('tests_failed', this.now());
    this.pending = true;
  }

  /** A worker on this floor changed: a task coming back is the turn ending, or its handoff arriving. */
  noteWorker(w: WorkerInfo) {
    const was = this.lastStatus.get(w.id);
    const stage = w.staff?.stage;
    this.lastStatus.set(w.id, { status: w.status, stage });
    if (!was) return;
    if ((was.status === 'working' && w.status === 'done') || (was.stage !== 'returned' && stage === 'returned')) {
      this.events.note('returned', this.now());
      this.pending = true;
    }
  }

  private where(): PlaceEnv {
    return { floorId: this.env.floorId, wing: this.env.wing(), stay: this.env.stay };
  }

  // ---- What the floor looks like -----------------------------------------------------------------

  facts(): OfficeFacts {
    const now = this.now();
    const date = new Date(now);
    const workers = this.env.workers().filter((w) => !isAsleep(w.status));
    const working = workers.filter((w) => w.status === 'working' || w.status === 'starting');
    const waiters = workers.filter((w) => w.status === 'needs_input' && !w.acked);
    for (const id of [...this.waitSeen.keys()]) if (!waiters.some((w) => w.id === id)) this.waitSeen.delete(id);
    for (const w of waiters) if (!this.waitSeen.has(w.id)) this.waitSeen.set(w.id, w.waitingSince ?? now);
    const since = (w: WorkerInfo) => this.waitSeen.get(w.id) ?? now;
    const seated = (w: WorkerInfo) => DESK_BY_ID.has(w.deskId);
    const longest = [...waiters].filter(seated).sort((a, b) => since(a) - since(b))[0];
    const busy = working.find((w) => seated(w) && !DESK_BY_ID.get(w.deskId)?.station);
    const people = this.env.people();
    if (working.length) this.lastWorkingAt = now;
    if (people.length) this.lastPeerAt = now;
    // The boss's office is the loft: up its stairs, inside its rectangle.
    const inBossOffice = people.some((p) => p.y > LOFT.y - 0.5 && p.x > LOFT.minX && p.x < LOFT.maxX && p.z > LOFT.minZ && p.z < LOFT.maxZ);
    const longestMs = waiters.length ? Math.max(...waiters.map((w) => now - since(w))) : 0;
    return {
      now,
      hour: date.getHours(),
      weekday: date.getDay(),
      workers: workers.length,
      working: working.length,
      waiting: waiters.length,
      longestWaitMin: Math.floor(longestMs / 60_000),
      waitingWorkerId: longest?.id,
      busyWorkerId: busy?.id,
      returned: this.events.count('returned', now),
      merged: this.events.count('merged', now),
      testsFailed: this.events.count('tests_failed', now),
      quietMin: working.length ? 0 : Math.floor((now - this.lastWorkingAt) / 60_000),
      awayMin: people.length ? 0 : Math.floor((now - this.lastPeerAt) / 60_000),
      inBossOffice,
      places: placesFor(this.where(), longest, busy),
    };
  }

  // ---- Looking, asking, telling ------------------------------------------------------------------

  /** Every POLL_MS: look at the floor, and ask when something has happened or it has been a while. */
  async poll(): Promise<void> {
    if (this.stopped) return;
    const f = this.facts();
    // A worker's wait has just grown long, or the boss has just been away long.
    const waiting = new Set(this.waitSeen.keys());
    for (const id of [...this.longWaiters]) if (!waiting.has(id)) this.longWaiters.delete(id);
    if (f.longestWaitMin * 60_000 >= LONG_WAIT_MS) {
      for (const id of waiting) {
        if (this.longWaiters.has(id) || this.now() - (this.waitSeen.get(id) ?? 0) < LONG_WAIT_MS) continue;
        this.longWaiters.add(id);
        this.pending = true;
      }
    }
    if (f.awayMin * 60_000 >= AWAY_MS && f.awayMin * 60_000 < AWAY_MS + POLL_MS) this.pending = true;
    const unwatched = !this.bossHere() && this.env.people().length === 0;
    if (this.unwatched && !unwatched) this.pending = true;
    this.unwatched = unwatched;
    const routine = unwatched ? UNWATCHED_ROUTINE_MS : ROUTINE_MS;
    const lastRoutine = unwatched ? this.lastConsiderAt : this.lastAskAt;
    if ((!unwatched && this.pending) || this.now() - lastRoutine >= routine) await this.consider(f);
  }

  /** Decides what the pets do about this state of the office: from the cache, or by asking. */
  async consider(f: OfficeFacts = this.facts()): Promise<void> {
    if (this.asking || this.stopped) return;
    const now = this.now();
    const sig = signatureOf(f);
    const hit = this.cache.get(sig, now);
    if (hit && now - hit.at < CACHE_MS) {
      this.pending = false;
      this.lastConsiderAt = now;
      // The same answer to the same state: tell the pets again only when it has been a while.
      if (this.lastApplied?.sig !== sig || now - this.lastApplied.at >= FEELING_TTL_MS / 2) this.apply(hit.verdict, f, sig);
      return;
    }
    const shared = this.cache.pending(sig);
    if (shared) {
      this.asking = true;
      this.pending = false;
      this.lastConsiderAt = now;
      try {
        const verdict = await shared;
        if (!this.stopped) {
          this.apply(verdict, f, sig);
        }
      } catch { /* The floor that asked handles the failure; this floor can retry. */ }
      finally { this.asking = false; }
      return;
    }
    // The least time between questions, an hour's worth, and a pause after trouble: the pets keep to their own day.
    if (now - this.lastAskAt < MIN_GAP_MS || now < this.pausedUntil) return;
    this.asked = this.asked.filter((t) => now - t < 3_600_000);
    if (this.asked.length >= MAX_PER_HOUR) return;
    this.asking = true;
    this.pending = false;
    this.lastAskAt = this.lastConsiderAt = now;
    this.asked.push(now);
    const started = Date.now();
    try {
      const verdict = await this.cache.query(sig, () => this.ask(f), this.now);
      this.usage.record(this.now(), true, verdict.cost);
      if (this.stopped) return;
      this.failures = 0;
      if (this.down) this.log('pet JEV is back');
      this.down = false;
      if (answerKey(verdict) !== this.lastVerdict) this.log(`pet JEV (${this.env.floorId}) ${Date.now() - started}ms ${describe('dog', verdict.dog)}; ${describe('cat', verdict.cat)}${verdict.cost !== undefined ? ` ($${verdict.cost.toFixed(5)})` : ''}`);
      this.apply(verdict, f, sig);
    } catch (err) {
      this.usage.record(this.now(), false);
      if (++this.failures >= FAILURES) {
        this.pausedUntil = this.now() + BREAKER_MS;
        this.failures = 0;
        // Said once when it goes away, not for every question after.
        if (!this.down) this.log(`pet JEV isn't answering (${(err as Error).message}); the pets keep to their own day and it is asked again in ${BREAKER_MS / 60_000} minutes`);
        this.down = true;
      }
    } finally {
      this.asking = false;
    }
  }

  private apply(v: Verdict, f: OfficeFacts, sig: string) {
    this.lastApplied = { sig, at: this.now() };
    this.lastVerdict = answerKey(v);
    const { trigger, detail } = triggerOf(f);
    const workers = this.env.workers();
    const waiting = workers.find((w) => w.id === f.waitingWorkerId);
    const busy = workers.find((w) => w.id === f.busyWorkerId);
    const order = <A extends string>(p: PetVerdict, act: A): PetOrder<A> | undefined => {
      if (p.confidence < MIN_CONFIDENCE) return undefined;
      const to = p.place === 'stay' ? undefined : targetOf(this.where(), p.place, waiting, busy);
      // A place that isn't there any more (its worker left meanwhile): it stays where it is.
      const feeling: PetFeeling = {
        mood: p.mood,
        trigger,
        ...(detail !== undefined ? { detail } : {}),
        place: to ? p.place : 'stay',
        ...(to && 'desk' in to && to.workerId ? { workerId: to.workerId } : {}),
        confidence: Math.round(p.confidence * 100) / 100,
        ...(p.runnerUp ? { runnerUp: p.runnerUp } : {}),
      };
      const rests = act === 'lie' || act === 'nap' || act === 'sleep';
      return { to, act, hurry: p.mood === 'excited' || p.mood === 'worried' || act === 'zoom', holdMs: act === 'zoom' ? 20_000 : rests ? 150_000 : 75_000, feeling };
    };
    // Barking is for a worker who is waiting; with none, it just stands.
    const dog = order<DogOrderAct>(v.dog, v.dog.act === 'bark' && !waiting ? 'stand' : (v.dog.act as DogOrderAct));
    const cat = order<CatOrderAct>(v.cat, v.cat.act as CatOrderAct);
    if (dog) this.env.dog.direct(dog);
    if (cat) this.env.cat.direct(cat);
    clearTimeout(this.clearTimer);
    // With no new word from JEV, the feelings fade from their name tags.
    this.clearTimer = setTimeout(() => {
      this.env.dog.setFeeling(undefined);
      this.env.cat.setFeeling(undefined);
    }, FEELING_TTL_MS);
    this.clearTimer.unref();
  }
}

function describe(pet: string, p: PetVerdict): string {
  return `${pet} ${p.mood}/${p.act}/${p.place} ${p.confidence}`;
}


function answerKey(v: Verdict): string {
  const pet = (p: PetVerdict) => [p.mood, p.act, p.place, p.confidence, p.runnerUp ?? null];
  return JSON.stringify([pet(v.dog), pet(v.cat)]);
}
