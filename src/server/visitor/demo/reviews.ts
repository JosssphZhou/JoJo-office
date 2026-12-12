// The demo's reviews: what happens between a task handed back and its merge, as the meeting room
// shows it (shared/meeting-room.ts). A project floor's reviewer reads each change that is handed back
// and writes a verdict. A pass merges. A fail sends the change back to its developer, who puts it
// right and hands it back for another round. While a review has the meeting table, its people sit
// there together.
//
// The page asks for this the way it asks the office's own room (GET /meetings/room). Every word of the
// answer is made here from the demo's tasks: no folder is looked into.
import { ROOM_CHAIRS, phaseOf, type ReviewRound, type RoomFile, type RoomFileKind, type RoomMeeting, type RoomSeat, type RoomState } from '../../../shared/meeting-room.js';
import type { WorkerStatus } from '../../../shared/protocol/workers.js';
import { words, type Lang, type Words } from '../lang.js';
import type { TaskRun } from './director.js';

export type Outcome = 'pass' | 'fail';

/** One round: the brief the reviewer was sent, and the report that came back. */
export interface Round {
  n: number;
  briefAt: number;
  /** When the reviewer sat down to it. */
  startedAt?: number;
  reportAt?: number;
  /** What its report says, decided when the brief goes out. The room only says so once the report is in. */
  outcome: Outcome;
  /** The problems a failed round's report lists. */
  issues: Words[];
  /** The developer was sent back with them. */
  rework: boolean;
}

export interface Review {
  id: string;
  /** The developer's task. Its token names the review's files. */
  run: TaskRun;
  floor: string;
  rounds: Round[];
  /** When it last moved. */
  at: number;
}

/** One of a review's files, as a token names it. */
export interface ReviewFile {
  review: Review;
  kind: RoomFileKind;
  /** The round it belongs to (0 for the task's own brief and handoff). */
  round: number;
}

/** Who an employee is to the room: the name in its window, what they're doing, and the task they have now. */
export type Who = (workerId: string, lang: Lang) => { name: string; status: WorkerStatus; run?: TaskRun } | undefined;

/** How often a first round fails. A second round passes: the developer put right what the report listed. */
const FAILS = 0.28;
/** How long a review keeps the table after its verdict (ms): the office's own keeps it a quarter of an hour, a visit is shorter. */
export const VERDICT_STAYS_MS = 30_000;
/** How many reviews a floor lists. */
const LISTED = 8;

const ISSUES: readonly Words[] = [
  words('列表为空时没有处理，页面会报错', "An empty list isn't handled, and the page throws"),
  words('新增的接口没有测试', 'The new endpoint has no test'),
  words('任务书要求的出错提示没有做', 'The error message the brief asks for is missing'),
  words('两个人同时保存时，后保存的会覆盖先保存的', 'When two people save at once, the later save overwrites the earlier one'),
  words('改动超出了任务书的范围，动了无关的模块', 'The change goes beyond the brief and touches an unrelated module'),
  words('文档没有随改动更新', "The docs weren't updated with the change"),
  words('迁移脚本不能重复执行', "The migration can't be run twice"),
  words('旧数据里的空值会让排序出错', 'Empty values in old records break the sort'),
  words('新加的测试在旧代码上也能通过，守不住这次改动', 'The new test passes on the old code too, so it guards nothing'),
  words('键盘操作走不通：焦点进不了新加的按钮', "It can't be used from the keyboard: focus never reaches the new button"),
];

const FILE_NAMES: Record<RoomFileKind, (n: number) => Words> = {
  task: () => words('任务书.md', 'brief.md'),
  brief: (n) => words(`审查任务书-第${n}轮.md`, `review-brief-${n}.md`),
  report: (n) => words(`审查报告-第${n}轮.md`, `review-report-${n}.md`),
  rework: (n) => words(`退修任务书-第${n}轮.md`, `rework-brief-${n}.md`),
  handoff: () => words('交回.md', 'handoff.md'),
};

/** The name a review's file goes by in the room. */
export const fileName = (kind: RoomFileKind, round: number, lang: Lang): string => FILE_NAMES[kind](round)[lang];

/** A short stable mark of a text, for the version the page holds. */
function mark(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16).padStart(8, '0');
}

export class Reviews {
  /** Newest first, by floor. */
  private readonly byFloor = new Map<string, Review[]>();
  /** The review each reviewer sat down to last: that one is theirs until they sit down to the next. */
  private readonly latest = new Map<string, Review>();
  /** Which review has each floor's table. */
  private tables = new Map<string, string>();
  private issuesLeft: Words[] = [];

  constructor(private readonly rand: () => number) {}

  private issue(): Words {
    if (!this.issuesLeft.length) this.issuesLeft = [...ISSUES].sort(() => this.rand() - 0.5);
    return this.issuesLeft.pop()!;
  }

  /** The review of a task, once it has been handed back. */
  of(run: TaskRun): Review | undefined {
    return this.byFloor.get(run.floor.id)?.find((r) => r.run === run);
  }

  /** A task was handed back: its first round's brief goes out, or the next round's after a rework. */
  open(run: TaskRun, at: number): Review {
    let review = this.of(run);
    if (!review) {
      review = { id: `${run.floor.key.toLowerCase()}-${run.pr ?? run.token.slice(0, 6)}`, run, floor: run.floor.id, rounds: [], at };
      const list = this.byFloor.get(run.floor.id) ?? [];
      this.byFloor.set(run.floor.id, list);
      list.unshift(review);
      // The oldest ones that are over go once the list is full.
      for (let i = list.length - 1; i >= 0 && list.length > LISTED; i--) if (this.over(list[i])) list.splice(i, 1);
    }
    const n = review.rounds.length + 1;
    const fails = n === 1 && this.rand() < FAILS;
    review.rounds.push({ n, briefAt: at, outcome: fails ? 'fail' : 'pass', issues: fails ? Array.from({ length: this.rand() < 0.4 ? 2 : 1 }, () => this.issue()) : [], rework: false });
    review.at = at;
    return review;
  }

  private over(r: Review): boolean {
    const last = r.rounds[r.rounds.length - 1];
    return !!r.run.mergedAt || (last?.reportAt !== undefined && last.outcome === 'pass');
  }

  /** The review on a floor that has waited longest for its reviewer. */
  waiting(floorId: string): Review | undefined {
    return [...(this.byFloor.get(floorId) ?? [])].reverse().find((r) => {
      const last = r.rounds[r.rounds.length - 1];
      return last && last.startedAt === undefined;
    });
  }

  /** The reviewer sits down to a review's latest round. */
  start(review: Review, reviewerId: string, at: number): Round {
    const round = review.rounds[review.rounds.length - 1];
    round.startedAt = at;
    review.at = at;
    this.latest.set(reviewerId, review);
    return round;
  }

  /** The report is in. */
  report(review: Review, round: number, at: number) {
    const r = review.rounds.find((x) => x.n === round);
    if (!r) return;
    r.reportAt = at;
    review.at = at;
  }

  /** What the latest round concluded, once its report is in. */
  verdict(run: TaskRun): Outcome | undefined {
    const last = this.of(run)?.rounds.at(-1);
    return last?.reportAt !== undefined ? last.outcome : undefined;
  }

  /** The problems the latest report lists. */
  issues(run: TaskRun): Words[] {
    return this.of(run)?.rounds.at(-1)?.issues ?? [];
  }

  /** The developer was sent back with the latest report's problems. */
  sentBack(run: TaskRun, at: number) {
    const review = this.of(run);
    const last = review?.rounds.at(-1);
    if (!review || !last) return;
    last.rework = true;
    review.at = at;
  }

  /** The review a file's token names, with which file it is. */
  file(token: string): ReviewFile | undefined {
    const m = /^([0-9a-f]{16})\.(task|brief|report|rework|handoff)\.(\d)$/.exec(token);
    if (!m) return undefined;
    const kind = m[2] as RoomFileKind;
    const round = Number(m[3]);
    for (const list of this.byFloor.values()) {
      const review = list.find((r) => r.run.token === m[1]);
      if (!review) continue;
      const r = review.rounds.find((x) => x.n === round);
      const there = kind === 'task' || kind === 'handoff' ? round === 0 : !!r && (kind === 'brief' || (kind === 'report' && r.reportAt !== undefined) || (kind === 'rework' && r.rework));
      return there ? { review, kind, round } : undefined;
    }
    return undefined;
  }

  /** The room as the page is told it, in `lang`. */
  room(lang: Lang, now: number, who: Who): RoomState & { on: true } {
    const all: RoomMeeting[] = [];
    for (const [floor, list] of this.byFloor) {
      for (const r of list) {
        const last = r.rounds[r.rounds.length - 1];
        const rounds: ReviewRound[] = r.rounds.map((x) => {
          const reported = x.reportAt !== undefined;
          return { n: x.n, briefAt: x.briefAt, ...(reported ? { reportAt: x.reportAt, verdict: x.outcome } : {}), issues: reported ? x.issues.map((w) => w[lang]) : [], issueCount: reported ? x.issues.length : 0, rework: x.rework };
        });
        const stands = phaseOf(rounds);
        // A brief its reviewer hasn't sat down to yet is waiting to be reviewed.
        const phase = stands === 'reviewing' && last.startedAt === undefined ? 'pending' : stands;
        const live = phase === 'reviewing' || phase === 'rework' || (phase !== 'pending' && last.reportAt !== undefined && now - last.reportAt < VERDICT_STAYS_MS);

        // Who is in it now: the reviewer until it sits down to another, the developer until the task is over.
        const seats: RoomSeat[] = [];
        for (const [id, review] of this.latest) {
          const w = review === r ? who(id, lang) : undefined;
          if (w) seats.push({ role: 'review', workerId: id, floor, name: w.name, status: w.status, round: [...r.rounds].reverse().find((x) => x.startedAt !== undefined)?.n ?? last.n });
        }
        const dev = who(r.run.member.id, lang);
        if (dev?.run === r.run && !r.run.mergedAt) {
          const back = [...r.rounds].reverse().find((x) => x.rework);
          seats.push({ role: back ? 'rework' : 'dev', workerId: r.run.member.id, floor, name: dev.name, status: dev.status, ...(back ? { round: back.n } : {}) });
        }

        const token = (kind: RoomFileKind, n: number) => `${r.run.token}.${kind}.${n}`;
        const files: RoomFile[] = [{ token: token('task', 0), kind: 'task', name: fileName('task', 0, lang) }];
        for (const x of r.rounds) {
          files.push({ token: token('brief', x.n), kind: 'brief', name: fileName('brief', x.n, lang), round: x.n });
          if (x.reportAt !== undefined) files.push({ token: token('report', x.n), kind: 'report', name: fileName('report', x.n, lang), round: x.n });
          if (x.rework) files.push({ token: token('rework', x.n), kind: 'rework', name: fileName('rework', x.n, lang), round: x.n });
        }
        files.push({ token: token('handoff', 0), kind: 'handoff', name: fileName('handoff', 0, lang) });
        all.push({ id: r.id, title: r.run.task.title[lang], task: `${r.run.task.kind}-${r.run.task.slug}`, floor, phase, round: last.n, rounds, seats, files, at: r.at, live });
      }
    }

    // The table on each floor: the review that has it keeps it while it's live; else the one under review or being put right, the latest first.
    const active = (m: RoomMeeting) => (m.phase === 'reviewing' || m.phase === 'rework' ? 1 : 0);
    const tables = new Map<string, string>();
    for (const floor of new Set(all.filter((m) => m.live).map((m) => m.floor!))) {
      const can = all.filter((m) => m.live && m.floor === floor).sort((a, b) => active(b) - active(a) || b.at - a.at);
      const kept = can.find((m) => m.id === this.tables.get(floor)) ?? can[0];
      tables.set(floor, kept.id);
      // Its reviewers take the review desk's chairs; the rest stay at the long table.
      const free: string[] = [...ROOM_CHAIRS.review];
      for (const s of kept.seats) {
        const chair = s.role === 'review' ? free.shift() : undefined;
        if (chair) s.chair = chair;
      }
    }
    this.tables = tables;
    const tabled = new Set(tables.values());
    const rank = (m: RoomMeeting) => (tabled.has(m.id) ? 2 : m.live ? 1 : 0);
    all.sort((a, b) => rank(b) - rank(a) || b.at - a.at);
    const body = { tables: Object.fromEntries(tables), meetings: all };
    return { on: true, v: `${lang}-${mark(JSON.stringify(body))}`, now, replay: false, ...body };
  }
}
