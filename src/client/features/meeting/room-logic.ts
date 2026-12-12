// What the meeting room's board, its door sign and its window all say about a review (see room.ts):
// which words, which color, which of the reviews go where. No three.js and no DOM here.
import { tr, trf } from '../../i18n';
import { RECENT, type ReviewPhase, type ReviewRound, type RoomMeeting, type RoomState, type SeatRole } from '../../../shared/meeting-room';

export type RoomOn = Extract<RoomState, { on: true }>;

/** The lobby's floor id: nobody works there, so its meeting room shows the whole building's reviews. */
export const LOBBY_FLOOR = 'herdr-all';

/** Color is only for where a review stands: under way, being put right or held up, failed, passed, or nothing to say yet. */
export type Tone = 'info' | 'warning' | 'danger' | 'success' | 'neutral';

const PHASE: Record<ReviewPhase, { text: () => string; tone: Tone }> = {
  pending: { text: () => tr('Waiting for review'), tone: 'neutral' },
  reviewing: { text: () => tr('Under review'), tone: 'info' },
  rework: { text: () => tr('Being reworked'), tone: 'warning' },
  failed: { text: () => tr('Did not pass'), tone: 'danger' },
  blocked: { text: () => tr('Blocked'), tone: 'warning' },
  passed: { text: () => tr('Passed review'), tone: 'success' },
  reported: { text: () => tr('Report in'), tone: 'neutral' },
};
export const phaseText = (p: ReviewPhase): string => PHASE[p].text();
export const phaseTone = (p: ReviewPhase): Tone => PHASE[p].tone;

/** How one round came out: its verdict, or that it's still being reviewed. */
export function roundOutcome(r: ReviewRound): { text: string; tone: Tone } {
  if (r.reportAt === undefined) return { text: tr('Under review'), tone: 'info' };
  if (r.verdict === 'pass') return { text: tr('Passed review'), tone: 'success' };
  if (r.verdict === 'fail') return { text: tr('Did not pass'), tone: 'danger' };
  if (r.verdict === 'blocked') return { text: tr('Blocked'), tone: 'warning' };
  return { text: tr('Report in'), tone: 'neutral' };
}

const ROLES: Record<SeatRole, () => string> = { host: () => tr('Host'), dev: () => tr('Developer'), rework: () => tr('Rework'), review: () => tr('Reviewer') };
export const roleText = (r: SeatRole): string => ROLES[r]();

export const roundText = (n: number): string => trf('Round {0}', n);

/** "3 blocking problems", or nothing when the report lists none. */
export const issuesText = (r: ReviewRound | undefined): string => (r && r.issueCount > 0 ? trf('{0} blocking', r.issueCount) : '');

/** How long ago, in a word: "just now", "12 min", "3 h", "2 d". */
export function elapsed(ms: number): string {
  const min = Math.floor(Math.max(0, ms) / 60_000);
  if (min < 1) return tr('just now');
  if (min < 60) return trf('{0} min', min);
  if (min < 48 * 60) return trf('{0} h', Math.floor(min / 60));
  return trf('{0} d', Math.floor(min / 1440));
}

const two = (n: number): string => String(n).padStart(2, '0');

/** A moment as the room writes it: the time today, "yesterday" and the time the day before, else the date. */
export function clockText(at: number, now: number): string {
  const d = new Date(at);
  const time = `${two(d.getHours())}:${two(d.getMinutes())}`;
  const day = (t: number) => {
    const x = new Date(t);
    return new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  };
  const days = Math.round((day(now) - day(at)) / 86_400_000);
  if (days <= 0) return time;
  if (days === 1) return trf('yesterday {0}', time);
  return trf('{0}/{1} {2}', d.getMonth() + 1, d.getDate(), time);
}

/** What a meeting's latest round is waiting on since: the brief while it's under review, else the report. */
export function sinceOf(m: RoomMeeting): number {
  const last = m.rounds[m.rounds.length - 1];
  return (m.phase === 'reviewing' || m.phase === 'pending' ? last?.briefAt : last?.reportAt) ?? m.at;
}

export interface RoomView {
  /** The meeting at the table. */
  table?: RoomMeeting;
  /** Live too, without the table. */
  also: RoomMeeting[];
  /** Over, within the day. */
  recent: RoomMeeting[];
  /** Older, with a pane still open. */
  older: RoomMeeting[];
  /** Every one of the above, in that order. */
  all: RoomMeeting[];
}

/**
 * The room's reviews as a floor sees them: its own, or (from the lobby, or when `building` is asked for)
 * the whole building's, where every floor's table counts as one more live meeting.
 */
export function roomView(state: RoomOn, floor: string | null, building = false): RoomView {
  const wide = building || !floor || floor === LOBBY_FLOOR;
  const mine = wide ? state.meetings : state.meetings.filter((m) => m.floor === floor);
  const tableId = !wide && floor ? state.tables[floor] : undefined;
  const table = mine.find((m) => m.id === tableId);
  const also = mine.filter((m) => m.live && m !== table);
  const rest = mine.filter((m) => !m.live);
  const recent = rest.filter((m) => state.now - m.at < RECENT);
  const older = rest.filter((m) => state.now - m.at >= RECENT);
  return { table, also, recent, older, all: [...(table ? [table] : []), ...also, ...recent, ...older] };
}

/** The day's reviews that are over, counted by how they came out. */
export function tally(list: readonly RoomMeeting[]): { passed: number; failed: number } {
  return { passed: list.filter((m) => m.phase === 'passed').length, failed: list.filter((m) => m.phase === 'failed' || m.phase === 'blocked' || m.phase === 'rework').length };
}

/** A line for the hint bar and the window's title: what the floor's room has on. */
export function roomLine(state: RoomState, floor: string | null): string {
  if (!state.on) return tr('Task folders not connected');
  const v = roomView(state, floor);
  const on = v.table ?? v.also[0];
  if (on) return `${phaseText(on.phase)}\u2003${on.title}`;
  return v.recent.length ? trf('{0} reviews in the last 24 hours', v.recent.length) : tr('No review in session');
}
