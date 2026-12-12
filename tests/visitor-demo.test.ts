// The demo office over an hour, on its own clock: every floor is at work when the doors open, hands go
// up and are answered, tasks are handed back, reviewed and merged, and no floor shows the same task
// twice. The hour is played in a moment by moving the director's clock; nothing is sent anywhere but
// into a list. And the demo's seats at the long table are the ones the office's own rule gives.
import test from 'node:test';
import assert from 'node:assert/strict';
import { seatsOf } from '../src/shared/long-table.js';
import { ROOM_CHAIRS, type RoomMeeting, type RoomState } from '../src/shared/meeting-room.js';
import type { ServerMsg } from '../src/shared/protocol.js';
import { mulberry32 } from '../src/shared/rng.js';
import { arrange } from '../src/server/herdr/seating.js';
import { roomDoc } from '../src/server/visitor/demo/boards.js';
import { CAST, DEMO_FLOORS, LOBBY_ID } from '../src/server/visitor/demo/cast.js';
import { Director, nameIn } from '../src/server/visitor/demo/director.js';
import { arrangeTable, type SeatKind } from '../src/server/visitor/demo/seats.js';
import { TASKS } from '../src/server/visitor/demo/tasks.js';

type Sent = ServerMsg & { floor: string };
type Room = RoomState & { on: true };
const REVIEWERS = new Set(CAST.filter((m) => m.role === 'review').map((m) => m.id));

function hour(seed: number) {
  let now = Date.parse('2026-10-03T09:00:00Z');
  const sent: Sent[] = [];
  /** Every review the room listed, as it was last seen, and every phase it was seen in. */
  const reviews = new Map<string, { last: RoomMeeting; phases: Set<string> }>();
  /** How a pull request's review stood at the moment it merged. */
  const mergedAs = new Map<number, string | undefined>();
  const look = () => {
    const room = director.room('en') as Room;
    for (const m of room.meetings) reviews.set(m.id, { last: m, phases: (reviews.get(m.id)?.phases ?? new Set()).add(m.phase) });
    return room;
  };
  const director: Director = new Director(
    {
      toFloor: (floor, msg) => {
        const m = msg('en');
        sent.push({ floor, ...m });
        if (m.t === 'merge.celebrate') mergedAs.set(m.number, look().meetings.find((r) => r.floor === floor && r.id.endsWith(`-${m.number}`))?.phase);
      },
      toAll: (msg) => sent.push({ floor: '*', ...msg('en') }),
      toViewers() {},
      changed() {},
    },
    { seed, now: () => now },
  );
  const opening = DEMO_FLOORS.map((f) => ({ floor: f, zh: director.workers(f.id, 'zh'), en: director.workers(f.id, 'en') }));
  // Looked at every ten seconds: is a hand up on each floor, and is anyone at work there?
  const handsUp = new Map<string, number>();
  const atWork = new Map<string, number>();
  const tabled = new Map<string, number>();
  const count = (tally: Map<string, number>, floor: string, yes: boolean) => yes && tally.set(floor, (tally.get(floor) ?? 0) + 1);
  for (let s = 1; s <= 3600; s++) {
    now += 1000;
    director.advance(now);
    if (s % 10) continue;
    const room = look();
    for (const f of DEMO_FLOORS) {
      const workers = director.workers(f.id, 'en');
      count(handsUp, f.id, workers.some((w) => w.status === 'needs_input'));
      count(atWork, f.id, workers.some((w) => w.status === 'working'));
      // Everyone has a seat of their own at the floor's table, at every look.
      const seats = seatsOf(director.table(f.id));
      assert.ok(workers.every((w) => seats.includes(w.deskId)), `everyone on ${f.name} sits at its table`);
      assert.equal(new Set(workers.map((w) => w.deskId)).size, workers.length, `a seat each on ${f.name}`);
      // The review at the meeting table has its people in chairs of their own: the reviewer's side, and the developer's.
      const at = room.meetings.find((m) => m.id === room.tables[f.id]);
      count(tabled, f.id, !!at);
      if (!at) continue;
      assert.ok(at.live && at.floor === f.id);
      const chairs = at.seats.flatMap((x) => (x.chair ? [x.chair] : []));
      assert.equal(new Set(chairs).size, chairs.length);
      for (const seat of at.seats) assert.ok(seat.role === 'review' ? ROOM_CHAIRS.review.includes(seat.chair as never) : !seat.chair, `${seat.role}: only reviewers sit, at the review desk`);
      for (const other of room.meetings) if (other !== at && other.floor === f.id) assert.ok(other.seats.every((x) => !x.chair), 'only the review at the table seats anyone');
    }
  }
  return { sent, director, opening, handsUp, atWork, tabled, reviews, mergedAs };
}

test('an hour of the demo office: everyone is at work when it opens, hands go up, work is handed back and merged, and no task comes round twice', () => {
  for (const seed of [1, 7, 20261003]) {
    const { sent, director, opening, handsUp, atWork, tabled, reviews, mergedAs } = hour(seed);

    // Nineteen employees on four floors: sixteen developers, each on a task already and named in both languages, and a reviewer on each project floor.
    assert.equal(opening.reduce((n, o) => n + o.en.length, 0), 19);
    const developers = opening.flatMap((o) => o.en).filter((w) => !REVIEWERS.has(w.id));
    assert.equal(developers.length, 16);
    assert.ok(developers.filter((w) => w.status === 'working' || w.status === 'needs_input').length >= 9, `most of them are busy when the office opens (seed ${seed})`);
    for (const { floor, zh, en } of opening) {
      assert.ok(en.length >= 3, `${floor.name} has a few employees`);
      assert.equal(en.filter((w) => REVIEWERS.has(w.id)).length, floor.id === LOBBY_ID ? 0 : 1, `${floor.name}'s reviewer`);
      for (const [i, w] of en.entries()) {
        assert.equal(w.createdBy, 'herdr');
        // A reviewer has nothing until the first change is handed back, and then its card says which pull request.
        if (REVIEWERS.has(w.id)) {
          if (w.topic) assert.match(w.topic, /^Review #\d+$/);
          if (zh[i].topic) assert.match(zh[i].topic!, /^审查 #\d+$/);
          continue;
        }
        assert.ok(w.topic && zh[i].topic, `${w.name} has a task`);
        assert.notEqual(w.topic, zh[i].topic, 'its title is in the language asked for');
        assert.ok(TASKS[floor.id].some((t) => t.title.en === w.topic && t.title.zh === zh[i].topic));
      }
    }

    // What the hour dealt the developers, floor by floor: nothing twice.
    const cast = new Map(CAST.map((m) => [nameIn(m.name, 'en'), m]));
    const floorOf = new Map(CAST.map((m) => [nameIn(m.name, 'en'), m.floor]));
    const dealt = new Map<string, string[]>();
    for (const m of sent) if (m.t === 'task.dispatch' && !cast.get(m.target)!.role) dealt.set(floorOf.get(m.target)!, [...(dealt.get(floorOf.get(m.target)!) ?? []), m.task]);
    for (const f of DEMO_FLOORS) {
      const list = dealt.get(f.id) ?? [];
      assert.ok(list.length >= (f.id === LOBBY_ID ? 6 : 14), `${f.name} takes on new tasks all hour (${list.length}, seed ${seed})`);
      assert.equal(new Set(list).size, list.length, `no task comes round twice on ${f.name} in an hour (seed ${seed})`);
      assert.ok(list.length < TASKS[f.id].length, `${f.name}'s list outlasts the hour`);

      const here = sent.filter((m) => m.floor === f.id);
      const updates = here.filter((m): m is Sent & { t: 'worker.update' } => m.t === 'worker.update').map((m) => m.worker);
      assert.ok(updates.filter((w) => w.status === 'needs_input' && !w.acked).length >= 4, `hands go up on ${f.name}`);
      assert.ok(here.filter((m) => m.t === 'desk.said').length >= 4, `and the boss answers them`);
      assert.ok(updates.some((w) => w.staff?.stage === 'returned' && w.staff.task?.handoff), `work is handed back on ${f.name}`);
      assert.ok(updates.some((w) => w.status === 'done' && !w.acked), 'with a cheer');
      // A hand is up for a good part of the hour, and not all of it.
      const share = (handsUp.get(f.id) ?? 0) / 360;
      assert.ok(share > 0.2 && share < 0.85, `a hand is up on ${f.name} ${Math.round(share * 100)}% of the hour (seed ${seed})`);
      assert.ok((atWork.get(f.id) ?? 0) / 360 > 0.9, `someone is at work on ${f.name} nearly all hour (seed ${seed})`);
      if (f.id === LOBBY_ID) continue;
      // Pull requests merge on the project floors (the lobby's plans and reviews are only handed back), and now and then tests go red first.
      const merges = here.filter((m): m is Sent & { t: 'merge.celebrate' } => m.t === 'merge.celebrate');
      assert.ok(merges.length >= 8, `pull requests merge on ${f.name} (${merges.length})`);
      assert.equal(new Set(merges.map((m) => m.number)).size, merges.length, 'each with a number of its own');
      assert.ok(updates.some((w) => w.staff?.stage === 'merged'));

      // Every change is reviewed before it merges: the reviewer is sent each one, most pass, and some are sent back and pass the second time.
      const reviewed = [...reviews.values()].filter((r) => r.last.floor === f.id);
      assert.ok(reviewed.length >= 8, `${f.name}'s changes are reviewed (${reviewed.length})`);
      assert.ok(sent.filter((m) => m.t === 'task.dispatch' && cast.get(m.target)?.role === 'review' && cast.get(m.target)!.floor === f.id).length >= 8, 'the reviewer is sent them');
      for (const m of merges) assert.equal(mergedAs.get(m.number), 'passed', `#${m.number} merged once its review passed (seed ${seed})`);
      const twice = reviewed.filter((r) => r.last.round === 2);
      assert.ok(twice.length >= 1, `a review on ${f.name} goes to a second round (seed ${seed})`);
      for (const r of twice) {
        const [first] = r.last.rounds;
        assert.equal(first.verdict, 'fail');
        assert.ok(first.rework && first.issueCount >= 1 && first.issues.length === first.issueCount);
        assert.ok(r.last.files.some((x) => x.kind === 'rework' && x.round === 1));
      }
      // (One that was sent back before the hour began is only ever seen in its second round.)
      assert.ok(twice.some((r) => r.phases.has('rework')), `a developer on ${f.name} is seen putting a change right (seed ${seed})`);
      assert.ok(reviewed.every((r) => r.last.round <= 2));
      // The meeting table has a review at it for a good part of the hour.
      const inUse = (tabled.get(f.id) ?? 0) / 360;
      assert.ok(inUse > 0.4, `${f.name}'s meeting table is in use ${Math.round(inUse * 100)}% of the hour (seed ${seed})`);
    }
    assert.ok(![...reviews.values()].some((r) => r.last.floor === LOBBY_ID), 'the lobby hands back plans, which nobody reviews');

    // A review's files open as text in the language asked for, each kind its own; a made-up token opens nothing.
    const room = director.room('zh') as Room;
    assert.deepEqual(director.room('zh', room.v), { same: true });
    const sample = room.meetings.find((m) => m.rounds.length > 1 && m.rounds[1].reportAt !== undefined) ?? room.meetings.find((m) => m.rounds.length > 1)!;
    assert.ok(sample, `a review with two rounds is still listed (seed ${seed})`);
    assert.deepEqual(sample.files.map((x) => x.kind).slice(0, 5), ['task', 'brief', 'report', 'rework', 'brief']);
    for (const file of sample.files) {
      const zh = roomDoc(director, file.token, 'zh');
      const en = roomDoc(director, file.token, 'en');
      assert.ok('text' in zh && 'text' in en, file.name);
      assert.equal(zh.name, file.name);
      assert.match(zh.text, /演示/);
      assert.match(en.text, /Demo /);
      if (file.kind === 'report') assert.match(zh.text, file.round === 1 ? /结论：不通过/ : /结论：通过/);
      if (file.kind === 'rework') assert.ok(sample.rounds[0].issues.every((issue) => zh.text.includes(issue)), 'the rework brief lists what the report found');
    }
    for (const token of ['', 'x', '../../etc/passwd', `${sample.files[0].token}/../x`, '0000000000000000.task.0', sample.files[0].token.replace('.task.0', '.report.9')]) assert.deepEqual(roomDoc(director, token, 'en'), { error: 'stale' }, token);
    assert.ok(sent.some((m) => m.t === 'tests.state' && m.state === 'failed') && sent.some((m) => m.t === 'tests.state' && m.state === 'passed'), 'tests go red and green again');

    // A developer's pull request shows by its desk: a draft while it is written, open once handed back, merged at the end; nobody's tag opens a page.
    const tagged = sent.filter((m): m is Sent & { t: 'worker.update' } => m.t === 'worker.update').map((m) => m.worker).filter((w) => w.pr);
    for (const state of ['draft', 'open', 'merged'] as const) assert.ok(tagged.some((w) => w.pr!.state === state), `a pull request is seen ${state}`);
    assert.ok(tagged.some((w) => w.pr!.checks === 'fail') && tagged.some((w) => w.pr!.checks === 'pass'), 'with its checks failing, and passing');
    assert.ok(tagged.every((w) => w.pr!.url === '' && !REVIEWERS.has(w.id)));

    // The dispatcher machine's record: every dispatch names its project and has a key, a handoff pays coins and a merge the jackpot, each by the key it was dispatched with.
    const dispatches = sent.filter((m): m is Sent & { t: 'task.dispatch' } => m.t === 'task.dispatch');
    assert.ok(dispatches.every((d) => d.key && d.project && ['Lobby', 'aurora-notes', 'sample-shop', 'trail-api'].includes(d.project)));
    const stages = sent.filter((m): m is Sent & { t: 'task.stage' } => m.t === 'task.stage');
    assert.ok(stages.filter((x) => x.stage === 'returned').length >= dispatches.length * 0.7, 'what is dispatched is handed back');
    assert.equal(stages.filter((x) => x.stage === 'merged').length, sent.filter((m) => m.t === 'merge.celebrate').length, 'a jackpot for every merge');
    // Each is named by the key its dispatch had (the few that aren't began before the hour did).
    const keys = new Set(dispatches.map((d) => d.key));
    assert.ok(stages.filter((x) => keys.has(x.key)).length >= stages.length * 0.7, 'by the key it was dispatched with');

    // A laptop's screen is a whole terminal's worth of rows, and a terminal opened late starts with what scrolled off.
    const screen = sent.find((m): m is Sent & { t: 'screen' } => m.t === 'screen')!;
    assert.deepEqual([screen.cols, screen.rows, Object.keys(screen.lines).length, screen.full], [80, 24, 24, true]);
    const frame = director.frame(CAST[0].id, 'zh')!;
    assert.ok(frame.full && frame.data.startsWith('\x1b[H'));
  }
});

test('the demo seats its people as the office\'s own long table does', () => {
  // The same people through the same changes, seated by the office's rule (server/herdr/seating.ts) and by the demo's (demo/seats.ts).
  const rand = mulberry32(42);
  const kinds: SeatKind[] = ['working', 'waiting', 'rest'];
  for (const size of [1, 3, 5, 6, 9]) {
    const people = Array.from({ length: size }, (_, i) => ({ id: `p${i}`, kind: 'rest' as SeatKind, seat: undefined as string | undefined }));
    for (let step = 0; step < 300; step++) {
      // One or two of them change what they're doing, as when a hand goes up or a task is handed back.
      for (let n = rand() < 0.3 ? 2 : 1; n > 0; n--) people[Math.floor(rand() * size)].kind = kinds[Math.floor(rand() * 3)];
      const theirs = arrange(people.map((p) => ({ ...p, manager: false })));
      const ours = arrangeTable(people);
      assert.deepEqual(ours.layout, theirs.layout);
      assert.deepEqual([...ours.seats], [...theirs.seats], `step ${step} with ${size} people`);
      for (const p of people) p.seat = ours.seats.get(p.id);
    }
  }
});

