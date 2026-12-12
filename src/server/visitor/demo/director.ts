// The demo office's employees: nineteen made-up agents who take tasks, read, edit, run tests, raise
// their hands, hand back, are reviewed and merge, on a clock of their own. Everything the page is told
// about them comes from here, in the visitor's language; none of it is read from this machine.
//
// Each employee plays the beats of a task (demo/script.ts) one after another, then draws the next
// task from its floor's list. A floor's list is dealt without putting tasks back until it runs out
// (thirty tasks a project floor, sixteen to twenty-one an hour), and the waits and the numbers a terminal
// prints are random, so an hour doesn't show the same thing twice. A project floor's reviewer takes
// no tasks: it reads each change its floor hands back (demo/reviews.ts). Everyone sits at their
// floor's long table by what they are doing (demo/seats.ts).
import { randomBytes } from 'node:crypto';
import { mulberry32 } from '../../../shared/rng.js';
import { layoutFor, type TableLayout } from '../../../shared/long-table.js';
import type { RoomReply } from '../../../shared/meeting-room.js';
import { MAIN_PANE_NAME, type StaffCard, type TaskStage } from '../../../shared/protocol/herdr.js';
import type { LiveFrame } from '../../../shared/protocol/live-terminal.js';
import type { WorkerAction, WorkerInfo, WorkerStatus } from '../../../shared/protocol/workers.js';
import type { ServerMsg } from '../../../shared/protocol.js';
import type { Lang, Words } from '../lang.js';
import { CAST, DEMO_FLOORS, type CastMember, type DemoFloor } from './cast.js';
import { Reviews, type ReviewFile, type Round } from './reviews.js';
import { reviewBeats, taskBeats, idleLines, type Beat } from './script.js';
import { arrangeTable, seatKind } from './seats.js';
import { QUESTIONS, TASKS, branchOf, hasPr, type Question, type TaskDef } from './tasks.js';
import { DemoTerminal, TERM_COLS, TERM_ROWS, type Line, type ScreenFrame } from './terminal.js';

/** How the director reaches the people in the office. Each message is built once for each language. */
export interface DirectorHost {
  toFloor(floorId: string, msg: (lang: Lang) => ServerMsg, droppable?: boolean): void;
  toAll(msg: (lang: Lang) => ServerMsg): void;
  /**
   * To whoever has that employee's terminal open. `added` is how many lines the frame adds at the bottom
   * in each language (someone who scrolled up keeps their place); without it the frame is a new screen.
   */
  toViewers(workerId: string, msg: (lang: Lang) => ServerMsg, added?: Record<Lang, number>, floorId?: string): void;
  /** An employee changed: the floor's dog and the elevator's counts follow. */
  changed(floorId: string, worker: WorkerInfo): void;
}

export interface DirectorOptions {
  /** The demo's dice. The same seed plays the same hour. */
  seed?: number;
  now?: () => number;
}

/** A task an employee has, or had. */
export interface TaskRun {
  task: TaskDef;
  floor: DemoFloor;
  member: CastMember;
  /** Names it for the staff card's files. */
  token: string;
  startedAt: number;
  stage: TaskStage;
  /** Its pull request: a draft from its first edit, ready once it's handed back. */
  pr?: number;
  handedAt?: number;
  mergedAt?: number;
  /** A reviewer's task: the change it reads, and which round of its review this is. */
  review?: { of: TaskRun; round: number };
}

/** Whether a task is over: merged, or handed back when it has nothing to merge. */
export const finished = (run: TaskRun): boolean => !!run.mergedAt || (!!run.handedAt && !hasPr(run.task));

interface Actor {
  member: CastMember;
  floor: DemoFloor;
  deskId: string;
  term: DemoTerminal;
  status: WorkerStatus;
  acked: boolean;
  action?: WorkerAction;
  activity?: Words;
  run?: TaskRun;
  beats?: Generator<Beat, void, void>;
  next?: Beat;
  dueAt: number;
  waitingSince?: number;
  workingSince?: number;
  failing?: string;
  createdAt: number;
}

/** How long before it opens the office has been at work, so nobody walks into a room of people who all just started. */
const WARM_UP_MS = 14 * 60_000;
/** How far apart the employees' first tasks start. */
const STAGGER_MS = 8 * 60_000;
/** How many finished tasks a floor remembers, for its boards. */
const HISTORY = 12;
/** How often a reviewer with nothing to read looks for the next handoff (ms). */
const LOOK_MS = 2000;

/** Nothing happens with a beat that only waits: nobody is told. */
const bare = (b: Beat): boolean => !b.lines && !b.status && b.action === undefined && !b.stage && !b.event && !b.activity;

export class Director {
  private readonly rand: () => number;
  private readonly now: () => number;
  private readonly actors = new Map<string, Actor>();
  /** When each of a floor's tasks was last dealt (the count of deals then). */
  private readonly used = new Map<string, Map<TaskDef, number>>();
  private dealt = 0;
  private readonly prs = new Map<string, number>();
  private readonly questions: Question[] = [];
  /** Finished tasks, newest first, by floor. */
  private readonly past = new Map<string, TaskRun[]>();
  /** The reviewers' finished rounds, newest first, by floor: an open staff card may still name one. */
  private readonly reviewed = new Map<string, TaskRun[]>();
  private readonly reviews: Reviews;
  private timer?: NodeJS.Timeout;
  /** While the office warms up, nothing is sent. */
  private muted = true;
  /** The time of the beat being played. */
  private clock = 0;

  constructor(
    private readonly host: DirectorHost,
    opts: DirectorOptions = {},
  ) {
    this.rand = mulberry32(opts.seed ?? randomBytes(4).readUInt32LE());
    this.now = opts.now ?? Date.now;
    this.reviews = new Reviews(this.rand);
    const now = this.now();
    const opened = now - WARM_UP_MS;
    for (const floor of DEMO_FLOORS) {
      this.prs.set(floor.id, floor.firstPr);
      this.past.set(floor.id, []);
      this.reviewed.set(floor.id, []);
      this.used.set(floor.id, new Map());
      for (const member of CAST.filter((m) => m.floor === floor.id)) {
        const term = new DemoTerminal();
        for (const line of idleLines(member, floor)) term.print(line);
        this.actors.set(member.id, { member, floor, deskId: '', term, status: 'idle', acked: true, dueAt: opened + Math.round(this.rand() * STAGGER_MS), createdAt: opened });
      }
      this.reseat(floor);
    }
    // The office has been open a while by the time anyone walks in.
    for (let t = opened; t < now; t += 1000) this.advance(t);
    this.advance(now);
    this.muted = false;
  }

  start() {
    this.timer = setInterval(() => this.advance(this.now()), 500);
    this.timer.unref();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Plays every beat that is due by `now`. */
  advance(now: number) {
    for (const a of this.actors.values()) {
      // Bounded, so a clock that jumped ahead can't spin here.
      for (let i = 0; i < 50 && a.dueAt <= now; i++) this.step(a, a.dueAt);
    }
  }

  private pick<T>(xs: readonly T[]): T {
    return xs[Math.floor(this.rand() * xs.length)];
  }

  /**
   * The next task for a floor: one of the few it hasn't had for longest (never, to begin with), so a
   * task only comes round again once every other one has had its turn.
   */
  private deal(floor: DemoFloor): TaskDef {
    const used = this.used.get(floor.id)!;
    const busy = new Set(this.on(floor.id).map((a) => a.run?.task));
    const waiting = TASKS[floor.id].filter((t) => !busy.has(t)).sort((a, b) => (used.get(a) ?? 0) - (used.get(b) ?? 0));
    const oldest = used.get(waiting[0]) ?? 0;
    // Among the ones never dealt any will do; after that, the one or two that have waited longest.
    const fresh = waiting.filter((t) => (used.get(t) ?? 0) === oldest);
    const task = this.pick(fresh.length > 1 ? fresh : waiting.slice(0, 2));
    used.set(task, ++this.dealt);
    return task;
  }

  private question(): Question {
    if (!this.questions.length) this.questions.push(...[...QUESTIONS].sort(() => this.rand() - 0.5));
    return this.questions.pop()!;
  }

  private asking(floor: DemoFloor): number {
    return [...this.actors.values()].filter((a) => a.floor === floor && a.status === 'needs_input').length;
  }

  /** The floor's reviewer, if it has one. */
  private reviewerOf(floor: DemoFloor): Actor | undefined {
    return this.on(floor.id).find((a) => a.member.role === 'review');
  }

  /** An employee's next task, as the beats to play: a developer takes the next of its floor's list, a reviewer the handoff that has waited longest (none: nothing to play yet). */
  private begin(a: Actor, at: number): Generator<Beat, void, void> | undefined {
    if (a.member.role === 'review') {
      const review = this.reviews.waiting(a.floor.id);
      if (!review) return undefined;
      const round = this.reviews.start(review, a.member.id, at);
      const of = review.run;
      const pr = of.pr ?? 0;
      a.run = { task: { kind: 'review', slug: of.task.slug, title: { zh: `审查 #${pr}`, en: `Review #${pr}` }, area: of.task.area }, floor: a.floor, member: a.member, token: randomHex(this.rand), startedAt: at, stage: 'working', pr, review: { of, round: round.n } };
      return reviewBeats({ rand: this.rand }, a.member, a.floor, { task: of.task, pr, round: round.n, outcome: round.outcome, issues: round.issues });
    }
    const task = this.deal(a.floor);
    const run: TaskRun = { task, floor: a.floor, member: a.member, token: randomHex(this.rand), startedAt: at, stage: 'working' };
    a.run = run;
    return taskBeats(
      {
        rand: this.rand,
        // About one hand up on every floor: whoever reaches a question while nobody is asking takes it, and now and then a second one does.
        wantsHand: () => this.rand() < (this.asking(a.floor) === 0 ? 0.9 : 0.06),
        question: () => this.question(),
        reviewed: () => !!this.reviewerOf(a.floor),
        verdict: () => this.reviews.verdict(run),
        issues: () => this.reviews.issues(run),
      },
      a.member,
      a.floor,
      task,
    );
  }

  /** One step of an employee's day, at `at`: its next beat, or a new task when the last one is over. */
  private step(a: Actor, at: number) {
    this.clock = at;
    if (!a.beats) {
      const beats = this.begin(a, at);
      if (!beats) {
        // Nothing to review yet: it looks again in a moment.
        a.dueAt = at + LOOK_MS;
        return;
      }
      a.beats = beats;
      a.next = beats.next().value ?? undefined;
    }
    const beat = a.next;
    if (!beat) {
      // The task is over: the next one starts with the next step.
      a.beats = undefined;
      return;
    }
    this.play(a, beat, at);
    const following = a.beats.next();
    a.next = following.done ? undefined : following.value;
    if (a.next) a.dueAt = at + a.next.wait;
    else a.beats = undefined;
  }

  private play(a: Actor, beat: Beat, at: number) {
    if (bare(beat)) return;
    const run = a.run!;
    const id = a.member.id;
    if (beat.event === 'dispatch') a.term.clear();
    if (beat.status) {
      if (beat.status === 'working' && a.status !== 'working') a.workingSince = at;
      const moves = seatKind(beat.status) !== seatKind(a.status);
      a.status = beat.status;
      // What it is doing changed: the table's stretches shift, and whoever is outside theirs now moves.
      if (moves) this.reseat(a.floor, a);
    }
    if (beat.action !== undefined) a.action = beat.action ?? undefined;
    if (beat.stage) run.stage = beat.stage;
    if (beat.activity) a.activity = beat.activity;
    if (beat.action === 'edit' && hasPr(run.task) && !run.pr) run.pr = this.nextPr(a.floor);

    switch (beat.event) {
      case 'dispatch':
        a.acked = true;
        this.send(() => this.host.toAll((lang) => ({ t: 'task.dispatch', target: nameIn(a.member.name, lang), model: a.member.model, task: run.task.title[lang], ts: at, executor: a.member.executor, project: projectIn(a.floor, lang), key: run.token })));
        break;
      case 'ask':
        a.acked = false;
        a.waitingSince = at;
        break;
      case 'answer':
        a.acked = true;
        a.waitingSince = undefined;
        if (beat.activity) {
          const reply = beat.activity;
          this.send(() => this.host.toFloor(a.floor.id, (lang) => ({ t: 'desk.said', workerId: id, text: reply[lang] })));
        }
        break;
      case 'tests-failed':
        a.failing = beat.activity?.en ?? 'Tests failed';
        this.send(() => this.host.toFloor(a.floor.id, () => ({ t: 'tests.state', workerId: id, state: 'failed', summary: a.failing! })));
        break;
      case 'tests-passed':
        if (a.failing) this.send(() => this.host.toFloor(a.floor.id, () => ({ t: 'tests.state', workerId: id, state: 'passed', summary: 'Tests passed' })));
        a.failing = undefined;
        break;
      case 'handoff':
        a.acked = false;
        a.waitingSince = at;
        run.handedAt = at;
        this.staged(a, run, 'returned');
        if (hasPr(run.task)) {
          run.pr ??= this.nextPr(a.floor);
          // The brief for its review goes out: the first round, or the next one after a rework.
          if (this.reviewerOf(a.floor)) this.reviews.open(run, at);
        } else this.remember(run);
        break;
      case 'rework':
        a.acked = true;
        this.reviews.sentBack(run, at);
        break;
      case 'verdict': {
        // The reviewer's report is in: its developer reads the verdict at its next look.
        const { of, round } = run.review!;
        const review = this.reviews.of(of);
        if (review) this.reviews.report(review, round, at);
        a.acked = false;
        a.waitingSince = at;
        run.handedAt = at;
        this.staged(a, run, 'returned');
        const list = this.reviewed.get(a.floor.id)!;
        list.unshift(run);
        if (list.length > HISTORY) list.length = HISTORY;
        break;
      }
      case 'settle':
        a.acked = true;
        a.waitingSince = undefined;
        break;
      case 'merge':
        run.mergedAt = at;
        this.remember(run);
        this.staged(a, run, 'merged');
        // The banner flies on its own floor: a building of sixteen merges about once a minute, a floor every few.
        this.send(() =>
          this.host.toFloor(a.floor.id, (lang) => ({ t: 'merge.celebrate', repo: `demo/${a.floor.name}`, number: run.pr ?? 0, title: run.task.title[lang], branch: branchOf(run.task), url: '', workerId: id, mergedAt: at })),
        );
        break;
    }

    if (beat.lines?.length) {
      const added: Record<Lang, Line[]> = { zh: [], en: [] };
      for (const line of beat.lines) {
        const more = a.term.print(line);
        added.zh.push(...more.zh);
        added.en.push(...more.en);
      }
      this.send(() => {
        this.host.toFloor(a.floor.id, (lang) => ({ t: 'screen', workerId: id, ...a.term.screen(lang) }), true);
        // A cleared screen is sent whole; after that, only what was printed.
        if (beat.event === 'dispatch') this.host.toViewers(id, (lang) => ({ t: 'live.frame', workerId: id, ...a.term.frame(lang) }));
        else this.host.toViewers(id, (lang) => ({ t: 'live.frame', workerId: id, ...DemoTerminal.append(added[lang]) }), { zh: added.zh.length, en: added.en.length });
      });
    }
    this.send(() => {
      this.host.toFloor(a.floor.id, (lang) => ({ t: 'worker.update', worker: this.info(a, lang) }));
      this.host.changed(a.floor.id, this.info(a, 'en'));
    });
  }

  /** A task was handed back or merged: the dispatcher machine pays out (coins, and the jackpot for a merge). */
  private staged(a: Actor, run: TaskRun, stage: 'returned' | 'merged') {
    this.send(() => this.host.toAll((lang) => ({ t: 'task.stage', key: run.token, target: nameIn(a.member.name, lang), task: run.task.title[lang], stage })));
  }

  private nextPr(floor: DemoFloor): number {
    const pr = (this.prs.get(floor.id) ?? 100) + 1;
    this.prs.set(floor.id, pr);
    return pr;
  }

  private remember(run: TaskRun) {
    const list = this.past.get(run.floor.id)!;
    list.unshift(run);
    if (list.length > HISTORY) list.length = HISTORY;
  }

  private send(fn: () => void) {
    if (!this.muted) fn();
  }

  /** Seats a floor's people at its table again. Whoever has to move is told (but not `except`, whose own update is on its way). */
  private reseat(floor: DemoFloor, except?: Actor) {
    const people = this.on(floor.id);
    const { seats } = arrangeTable(people.map((p) => ({ id: p.member.id, kind: seatKind(p.status), ...(p.deskId ? { seat: p.deskId } : {}) })));
    for (const p of people) {
      const seat = seats.get(p.member.id);
      if (!seat || seat === p.deskId) continue;
      p.deskId = seat;
      if (p !== except) this.send(() => this.host.toFloor(floor.id, (lang) => ({ t: 'worker.update', worker: this.info(p, lang) })));
    }
  }

  /** The long table a floor's team sits at: as long as the team. */
  table(floorId: string): TableLayout {
    return layoutFor(this.on(floorId).length, false);
  }

  private info(a: Actor, lang: Lang): WorkerInfo {
    const { member, run } = a;
    const busy = a.status === 'working' || a.status === 'needs_input';
    return {
      id: member.id,
      kind: 'agent',
      provider: member.provider,
      deskId: a.deskId,
      name: member.name,
      ...(run ? { topic: run.task.title[lang], title: run.task.title[lang] } : {}),
      staff: {
        actualModel: member.model,
        actualEffort: member.effort,
        requestedModel: member.model,
        requestedEffort: member.effort,
        executor: member.executor,
        ...(run ? { stage: run.stage, task: { name: run.task.title[lang], token: run.token, handoff: !!run.handedAt, startedAt: run.startedAt } } : {}),
      },
      color: member.color,
      status: a.status,
      acked: a.acked,
      ...(a.waitingSince ? { waitingSince: a.waitingSince } : {}),
      // A developer's pull request, by its desk: a draft from the first edit, open once handed back, red while its tests fail, merged at the end.
      ...(run?.pr && !run.review ? { pr: { number: run.pr, url: '', state: run.mergedAt ? ('merged' as const) : run.handedAt ? ('open' as const) : ('draft' as const), checks: a.failing ? ('fail' as const) : run.handedAt ? ('pass' as const) : ('pending' as const) } } : {}),
      // A raised hand is a question (`activity` is what it asks), which the banner over the office words as one.
      ...(a.status === 'needs_input' ? { asking: 'question' as const } : {}),
      createdBy: 'herdr',
      createdAt: a.createdAt,
      cols: TERM_COLS,
      rows: TERM_ROWS,
      viewers: [],
      viewerIds: [],
      ...(a.activity ? { activity: a.activity[lang] } : {}),
      ...(a.action && a.status === 'working' ? { action: a.action } : {}),
      ...(busy && run && a.activity ? { task: { name: a.activity[lang], summary: branchOf((run.review?.of ?? run).task) } } : {}),
      ...(a.status === 'working' && a.workingSince ? { workingSince: a.workingSince } : {}),
    };
  }

  private on(floorId: string | undefined): Actor[] {
    return [...this.actors.values()].filter((a) => a.floor.id === floorId);
  }

  /** The employees on a floor, for whoever arrives there. */
  workers(floorId: string | undefined, lang: Lang): WorkerInfo[] {
    return this.on(floorId).map((a) => this.info(a, lang));
  }

  /** Their laptops' screens. */
  screens(floorId: string | undefined, lang: Lang): { workerId: string; frame: ScreenFrame }[] {
    return this.on(floorId).map((a) => ({ workerId: a.member.id, frame: a.term.screen(lang) }));
  }

  /** Whose tests are red on a floor, for whoever arrives there (the smoke and the cross are drawn from these). */
  failing(floorId: string | undefined): { workerId: string; summary: string }[] {
    return this.on(floorId).flatMap((a) => (a.failing ? [{ workerId: a.member.id, summary: a.failing }] : []));
  }

  /** The elevator's counts for a floor. */
  counts(floorId: string): { workers: number; busy: number; waiting: number } {
    const list = this.on(floorId);
    return { workers: list.length, busy: list.filter((a) => a.status === 'working').length, waiting: list.filter((a) => !a.acked).length };
  }

  /** The floor an employee sits on. */
  floorOf(workerId: string): string | undefined {
    return this.actors.get(workerId)?.floor.id;
  }

  /** What an employee's staff card shows. */
  card(workerId: string, lang: Lang, _floorId?: string): StaffCard | undefined {
    const a = this.actors.get(workerId);
    if (!a) return undefined;
    return { workerId, origName: a.member.name === MAIN_PANE_NAME ? '' : a.member.name, workspace: a.floor.id === 'herdr-all' ? (lang === 'zh' ? '办公室' : 'office') : a.floor.name, tab: a.run ? branchOf((a.run.review?.of ?? a.run).task) : undefined, lines: a.term.tail(lang, 12) };
  }

  /** An employee's whole terminal, for a page opening it, or scrolled `away` lines up from the latest. */
  frame(workerId: string, lang: Lang, away = 0, _floorId?: string): LiveFrame | undefined {
    return this.actors.get(workerId)?.term.frame(lang, away);
  }

  /** How far up an employee's terminal can be scrolled, in lines. */
  scrollable(workerId: string, lang: Lang): number {
    return this.actors.get(workerId)?.term.above(lang) ?? 0;
  }

  /** The task an employee has now, and the task a token names (an open card may be a task behind). */
  runOf(workerId: string, token: string): TaskRun | undefined {
    const a = this.actors.get(workerId);
    if (!a) return undefined;
    return a.run?.token === token ? a.run : [...(this.past.get(a.floor.id) ?? []), ...(this.reviewed.get(a.floor.id) ?? [])].find((r) => r.token === token && r.member === a.member);
  }

  /** The meeting room: the reviews under way, in `lang`. `v` is the version the page has. */
  room(lang: Lang, v?: string): RoomReply {
    const state = this.reviews.room(lang, this.now(), (id, l) => {
      const a = this.actors.get(id);
      return a && { name: nameIn(a.member.name, l), status: a.status, run: a.run };
    });
    return v && v === state.v ? { same: true } : state;
  }

  /** A round of a task's review. */
  roundOf(run: TaskRun, n: number): Round | undefined {
    return this.reviews.of(run)?.rounds.find((r) => r.n === n);
  }

  /** The review one of the room's files belongs to, by its token. */
  roomFile(token: string): (ReviewFile & { reviewer?: CastMember }) | undefined {
    const found = this.reviews.file(token);
    return found && { ...found, reviewer: this.reviewerOf(found.review.run.floor)?.member };
  }

  /** What a floor's boards are drawn from: the tasks under way, the ones done lately, and the ones not dealt yet. */
  board(floorId: string): { floor: DemoFloor; current: TaskRun[]; past: TaskRun[]; upcoming: TaskDef[] } | undefined {
    const floor = DEMO_FLOORS.find((f) => f.id === floorId);
    if (!floor) return undefined;
    const current = this.on(floorId).flatMap((a) => (a.run && !a.run.review && !finished(a.run) ? [a.run] : []));
    const used = this.used.get(floorId)!;
    const taken = new Set([...current, ...(this.past.get(floorId) ?? [])].map((r) => r.task));
    const upcoming = TASKS[floorId].filter((t) => !taken.has(t)).sort((x, y) => (used.get(x) ?? 0) - (used.get(y) ?? 0));
    return { floor, current, past: this.past.get(floorId) ?? [], upcoming };
  }
}

const randomHex = (rand: () => number): string => Array.from({ length: 4 }, () => Math.floor(rand() * 0x10000).toString(16).padStart(4, '0')).join('');

export { branchOf };

/** A floor's project by name, as a dispatch names it. */
const projectIn = (floor: DemoFloor, lang: Lang): string => (floor.id === 'herdr-all' ? (lang === 'zh' ? floor.name : 'Lobby') : floor.name);

/** An employee's name in a sentence: the unnamed main conversation is called by what it is. */
export const nameIn = (name: string, lang: Lang): string => (name === MAIN_PANE_NAME ? (lang === 'zh' ? MAIN_PANE_NAME : 'Main chat') : name);
