import test from 'node:test';
import assert from 'node:assert/strict';
import { BOARDS, LOFT, MEETING_ROOM, MEETING_SEATS, MEETING_TABLE, TV, JUKEBOX, SEATING_BY_ID, WHITEBOARD } from '../src/shared/layout.js';
import { AISLES, ELEVATOR_DOOR, STOPS } from '../src/shared/flow.js';
import { layoutFor, TABLE_CAPACITY } from '../src/shared/long-table.js';
import { LOUNGE } from '../src/shared/lounge.js';
import { REVIEW_DESK, REVIEW_SCREEN, REVIEW_SEATS } from '../src/shared/review-desk.js';
import { BOSS_CHAIRS, GRILL_CHAIRS } from '../src/shared/grill-room.js';
import { ROOM_CHAIRS } from '../src/shared/meeting-room.js';
import { officeNav } from '../src/shared/nav.js';

test('the entire 99 square metre loft sits on the meeting room', () => {
  assert.ok(MEETING_ROOM.minX <= LOFT.minX && MEETING_ROOM.maxX >= LOFT.maxX);
  assert.ok(MEETING_ROOM.minZ <= LOFT.minZ && MEETING_ROOM.maxZ >= LOFT.maxZ);
});

test('the TV frame, jukebox and lounge seats stay north of the loft projection', () => {
  assert.ok(TV.z + (TV.width + 0.3) / 2 < LOFT.minZ, 'the full TV frame must be uncovered');
  assert.ok(JUKEBOX.z + JUKEBOX.width / 2 + 0.05 < LOFT.minZ, 'jukebox is outside the loft');
  for (const [id, half] of [['couch', 2.2], ['lounge-beanbag-1', 0.5], ['lounge-beanbag-2', 0.5]] as const) {
    assert.ok(SEATING_BY_ID.get(id)!.z + half < LOFT.minZ, id);
  }
});

test('every interaction stop is walkable, including the TV viewing position', () => {
  for (const shape of [0, 1, 2, layoutFor(TABLE_CAPACITY, true)]) {
    const nav = officeNav(shape);
    for (const { name, at } of STOPS) {
      // The unchanged balcony stop is on the wall edge of the coarse grid.
      if (name !== 'balcony doors') assert.ok(nav.walkable(...at), `${name} is inside furniture`);
      const route = nav.route(ELEVATOR_DOOR, at);
      assert.ok(route.length > 1, `${name} is unreachable`);
    }
    // A two-metre-wide standing area immediately ahead of the TV, apart from the seated furniture.
    for (let x = TV.x - 2.5; x <= TV.x - 1; x += 0.5) for (let z = TV.z - 1; z <= TV.z + 1; z += 0.5) {
      assert.ok(nav.walkable(x, z), `TV viewing floor (${x}, ${z}) is blocked`);
    }
  }
  assert.ok(AISLES[0].box.maxX - AISLES[0].box.minX >= 3.5);
});


test('the meeting room has one table and five chairs, the grilling panes take them and the boss sits across', () => {
  assert.equal(MEETING_SEATS.length, 5);
  for (const s of MEETING_SEATS) {
    assert.ok(Math.abs(s.x - MEETING_TABLE.x) < MEETING_TABLE.width / 2 && Math.abs(s.z - MEETING_TABLE.z) < MEETING_TABLE.depth / 2, `${s.id} is at the table`);
  }
  assert.deepEqual(new Set(GRILL_CHAIRS), new Set(MEETING_SEATS.map((s) => s.id)));
  for (const [grill, boss] of Object.entries(BOSS_CHAIRS)) {
    const [a, b] = [grill, boss].map((id) => MEETING_SEATS.find((s) => s.id === id)!);
    assert.ok(Math.abs(a.x - b.x) < 0.01 && Math.sign(a.z - MEETING_TABLE.z) === -Math.sign(b.z - MEETING_TABLE.z), `${boss} is across the table from ${grill}`);
  }
  assert.ok(LOUNGE.rug.z + LOUNGE.rug.depth / 2 < LOFT.minZ);
});

test('the review desk seats the reviewers and hides no board on the north wall', () => {
  assert.deepEqual(ROOM_CHAIRS.review, REVIEW_SEATS.map((s) => s.id));
  const boards = [WHITEBOARD, BOARDS.issues, BOARDS.queue, BOARDS.pulls];
  const bottom = Math.min(...boards.map((b) => b.y - b.height / 2));
  assert.ok(REVIEW_DESK.height < bottom, 'the desk is lower than the boards');
  // The screen stands up past their bottom edge, so it stands in front of the bare wall between two of them.
  const [left, right] = [REVIEW_SCREEN.x - REVIEW_SCREEN.width / 2, REVIEW_SCREEN.x + REVIEW_SCREEN.width / 2];
  for (const b of boards) assert.ok(right < b.x - b.width / 2 || left > b.x + b.width / 2, `the screen is clear of the board at x ${b.x}`);
});
