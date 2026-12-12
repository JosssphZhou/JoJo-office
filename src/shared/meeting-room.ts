// The reviews under way while the office watches herdr, as `GET /meetings/room` says them
// (server/herdr/meeting-room.ts makes it, client/features/meeting/room.ts shows it). The routes and the
// type keep the meeting room's name: reviews were held there before it became the grilling panes'
// (shared/grill-room.ts).
//
// A task goes to a reviewer, comes back with a verdict, is sent back to be put right, and is reviewed
// again. Each of those is a review here, and while one is on, its reviewer leaves the long table and
// sits at the floor's review desk (shared/review-desk.ts), whose screen shows how it stands.

import type { WorkerStatus } from './protocol.js';

/** What a review report concluded. */
export type ReviewVerdict = 'pass' | 'fail' | 'blocked';

/**
 * Where a review stands. From its files: a brief with no report yet is being reviewed; a report that
 * failed (or was blocked) and has a rework brief is being put right; otherwise it stands at its last
 * report's verdict (`reported` when the report gives none that can be read). And from who is here: a
 * brief whose reviewer isn't (not sent out yet, or gone without a report) is `pending`.
 */
export type ReviewPhase = 'pending' | 'reviewing' | 'rework' | 'failed' | 'blocked' | 'passed' | 'reported';

/** One round: the brief a reviewer was sent, and the report that came back. */
export interface ReviewRound {
  n: number;
  /** When the brief was written and when the report was (ms since the epoch), where there is one. */
  briefAt?: number;
  reportAt?: number;
  verdict?: ReviewVerdict;
  /** The problems the report says block delivery: its first few, each in a line, and how many in all. */
  issues: string[];
  issueCount: number;
  /** A rework brief followed this round's report. */
  rework: boolean;
}

export type SeatRole = 'host' | 'dev' | 'rework' | 'review';

/** Someone in a review: a herdr pane that is still open. */
export interface RoomSeat {
  role: SeatRole;
  /** The employee (see WorkerInfo.id) and the floor it is on. */
  workerId: string;
  floor: string;
  /** The line over its head, else its herdr name. */
  name: string;
  status: WorkerStatus;
  /** The round it was sent in for (a reviewer, or a developer sent back). */
  round?: number;
  /** Its chair at the review desk (`review-1`), for a reviewer sat there now. */
  chair?: string;
}

export type RoomFileKind = 'task' | 'brief' | 'report' | 'rework' | 'handoff';

/** A file of the review's the window can open: by this token, never by a path. */
export interface RoomFile {
  token: string;
  kind: RoomFileKind;
  /** Its name in the task folder. */
  name: string;
  round?: number;
}

export interface RoomMeeting {
  id: string;
  /** What is under review, in a line. */
  title: string;
  /** The task folder it is in, by name. */
  task: string;
  /** The floor it is on: where its people are, else the project whose manager's folder it is in. */
  floor?: string;
  phase: ReviewPhase;
  /** The latest round, and every round oldest first. */
  round: number;
  rounds: ReviewRound[];
  seats: RoomSeat[];
  files: RoomFile[];
  /** When it last moved: its newest brief, report or rework brief. */
  at: number;
  /** It could have the table now: under review or being put right with its people here, or its verdict just came in. */
  live: boolean;
}

/** What the page asks for every few seconds. `v` changes when anything in it does. */
export type RoomState =
  | { on: false }
  | {
      on: true;
      v: string;
      /** The office's clock, or the moment being replayed (AGENT_OFFICE_MEETING_AS_OF). */
      now: number;
      replay: boolean;
      /** The review at the review desk, by floor. */
      tables: Record<string, string>;
      /** Live ones first, then by `at`, newest first: the day's reviews, and older ones whose panes are still open. */
      meetings: RoomMeeting[];
    };

/** The page already has this version. */
export type RoomReply = RoomState | { same: true };

export type RoomDocReply = { text: string; name: string; truncated?: boolean } | { error: 'missing' | 'unavailable' | 'stale' };

/** How long a meeting keeps the table after its verdict comes in (ms). */
export const VERDICT_LINGER = 15 * 60_000;
/** How far back the room lists reviews whose panes have all closed (ms). */
export const RECENT = 24 * 3600_000;

/** The review desk's chairs, in the order its reviewers take them. The rest of a review's people stay at the long table. */
export const ROOM_CHAIRS = { review: ['review-1', 'review-2'] } as const;

/** Where a review stands by its rounds (oldest first), before who is here is looked at. */
export function phaseOf(rounds: readonly ReviewRound[]): Exclude<ReviewPhase, 'pending'> {
  const last = rounds[rounds.length - 1];
  if (!last || last.reportAt === undefined) return 'reviewing';
  if (last.verdict === 'pass') return 'passed';
  if (last.verdict === undefined) return 'reported';
  if (last.rework) return 'rework';
  return last.verdict === 'blocked' ? 'blocked' : 'failed';
}
