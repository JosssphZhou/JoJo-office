import test from 'node:test';
import assert from 'node:assert/strict';
import { LOBBY_FLOOR, clockText, elapsed, issuesText, phaseText, phaseTone, roleText, roomLine, roomView, roundOutcome, roundText, sinceOf, tally } from '../src/client/features/meeting/room-logic.js';
import type { ReviewPhase, RoomMeeting, RoomState } from '../src/shared/meeting-room.js';

const NOW = new Date(2026, 9, 3, 1, 30).getTime();
const HOUR = 3600_000;

const meeting = (id: string, floor: string | undefined, phase: ReviewPhase, at: number, extra: Partial<RoomMeeting> = {}): RoomMeeting => ({
  id,
  title: `review ${id}`,
  task: 'task',
  ...(floor ? { floor } : {}),
  phase,
  round: 1,
  rounds: [{ n: 1, briefAt: at - 600_000, ...(phase === 'reviewing' || phase === 'pending' ? {} : { reportAt: at }), issues: [], issueCount: 0, rework: phase === 'rework' }],
  seats: [],
  files: [],
  at,
  live: false,
  ...extra,
});

/** Two floors: A has one review at its table and one more going on; B has one at its table; and there are the day's and older ones. */
const state: Extract<RoomState, { on: true }> = {
  on: true,
  v: 'v1',
  now: NOW,
  replay: false,
  tables: { A: 'a1', B: 'b1' },
  meetings: [
    meeting('a1', 'A', 'reviewing', NOW - 600_000, { live: true }),
    meeting('b1', 'B', 'rework', NOW - HOUR, { live: true }),
    meeting('a2', 'A', 'reviewing', NOW - 2 * HOUR, { live: true }),
    meeting('a3', 'A', 'passed', NOW - 3 * HOUR),
    meeting('b2', 'B', 'failed', NOW - 5 * HOUR),
    meeting('x1', undefined, 'passed', NOW - 6 * HOUR),
    meeting('a4', 'A', 'failed', NOW - 30 * HOUR),
  ],
};
const ids = (list: readonly RoomMeeting[]) => list.map((m) => m.id);

test('a floor’s meeting room shows its own reviews; the lobby’s, and the window when asked, the whole building’s', () => {
  const a = roomView(state, 'A');
  assert.deepEqual([a.table?.id, ids(a.also), ids(a.recent), ids(a.older)], ['a1', ['a2'], ['a3'], ['a4']]);
  assert.deepEqual(ids(a.all), ['a1', 'a2', 'a3', 'a4']);
  const b = roomView(state, 'B');
  assert.deepEqual([b.table?.id, ids(b.also), ids(b.recent), ids(b.older)], ['b1', [], ['b2'], []]);
  // Nobody works in the lobby: no table of its own, every floor's live review, and the ones with no floor.
  for (const wide of [roomView(state, LOBBY_FLOOR), roomView(state, 'A', true), roomView(state, null)]) {
    assert.equal(wide.table, undefined);
    assert.deepEqual([ids(wide.also), ids(wide.recent), ids(wide.older)], [['a1', 'b1', 'a2'], ['a3', 'b2', 'x1'], ['a4']]);
  }
  assert.deepEqual(roomView(state, 'empty-floor').all, []);
  assert.deepEqual(tally(roomView(state, LOBBY_FLOOR).recent), { passed: 2, failed: 1 });
});

test('the room says where a review stands in the page’s language, with a color only for that', () => {
  // The test setup's browser is Chinese: every one of these has to be in the Chinese dictionary.
  const phases: [ReviewPhase, string, string][] = [
    ['pending', '等审查', 'neutral'],
    ['reviewing', '审查中', 'info'],
    ['rework', '退修中', 'warning'],
    ['failed', '不通过', 'danger'],
    ['blocked', '阻塞', 'warning'],
    ['passed', '通过', 'success'],
    ['reported', '已出报告', 'neutral'],
  ];
  for (const [phase, text, tone] of phases) assert.deepEqual([phaseText(phase), phaseTone(phase)], [text, tone], phase);
  assert.deepEqual((['host', 'dev', 'rework', 'review'] as const).map(roleText), ['主持', '开发', '退修', '审查']);
  assert.equal(roundText(3), '第 3 轮');
  assert.deepEqual(roundOutcome({ n: 1, issues: [], issueCount: 0, rework: false }), { text: '审查中', tone: 'info' });
  assert.deepEqual(roundOutcome({ n: 1, reportAt: NOW, verdict: 'fail', issues: [], issueCount: 0, rework: false }), { text: '不通过', tone: 'danger' });
  assert.deepEqual(roundOutcome({ n: 1, reportAt: NOW, issues: [], issueCount: 0, rework: false }), { text: '已出报告', tone: 'neutral' });
  assert.equal(issuesText({ n: 1, issues: ['x'], issueCount: 2, rework: false }), '2 个挡路问题');
  assert.equal(issuesText({ n: 1, issues: [], issueCount: 0, rework: false }), '');
  assert.equal(roomLine({ on: false }, 'A'), '未连接任务目录');
  assert.equal(roomLine(state, 'A'), '审查中\u2003review a1');
  assert.equal(roomLine(state, LOBBY_FLOOR), '审查中\u2003review a1');
  assert.equal(roomLine({ ...state, tables: {}, meetings: state.meetings.filter((m) => !m.live) }, 'A'), '最近 24 小时 1 场审查');
  assert.equal(roomLine({ ...state, tables: {}, meetings: [] }, 'A'), '现在没有审查');
});

test('times are short: how long a review has been where it stands, and when a past one ended', () => {
  assert.deepEqual([0, 59_000, 12 * 60_000, 3 * HOUR, 30 * HOUR, 72 * HOUR].map(elapsed), ['刚刚', '刚刚', '12 分钟', '3 小时', '30 小时', '3 天']);
  assert.equal(clockText(new Date(2026, 9, 3, 0, 5).getTime(), NOW), '00:05');
  assert.equal(clockText(new Date(2026, 9, 2, 22, 53).getTime(), NOW), '昨天 22:53');
  assert.equal(clockText(new Date(2026, 8, 26, 15, 8).getTime(), NOW), '9月26日 15:08');
  // Under review counts from the brief; once a report is in, from the report.
  assert.equal(sinceOf(state.meetings[0]), state.meetings[0].rounds[0].briefAt);
  assert.equal(sinceOf(state.meetings[3]), state.meetings[3].rounds[0].reportAt);
});
