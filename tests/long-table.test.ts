import test from 'node:test';
import assert from 'node:assert/strict';
import { DESK_BY_ID, FLOOR, deskSeat } from '../src/shared/layout.js';
import { OFFICE_PLAN } from '../src/shared/maps/index.js';
import { headSeat, isHeadSeat, TABLE, TABLE_CAPACITY, TABLE_SEATS, layoutFor, seatOrder, seatsOf, slotsFor, tableBoxes, tableSides, type TableLayout } from '../src/shared/long-table.js';
import { officeNav, route, wayIn, wayHome } from '../src/shared/nav.js';
import { arrange, isManager, mapSeats, tabLabels, type Sitter } from '../src/server/herdr/seating.js';

const seat = (id: string) => DESK_BY_ID.get(id)!;

test('every seat of every table is a known place, on its own spot', () => {
  assert.equal(TABLE_SEATS.length, TABLE.axes.length * TABLE.perTable + 9);
  assert.equal(TABLE_CAPACITY, TABLE.axes.length * TABLE.perTable);
  for (const d of TABLE_SEATS) {
    assert.equal(DESK_BY_ID.get(d.id), d);
    assert.equal(OFFICE_PLAN.byId.get(d.id), d);
    assert.ok(d.table, `${d.id} says it is at a table`);
  }
  for (let count = 1; count <= TABLE_CAPACITY; count++) {
    const layout = layoutFor(count, true);
    const active = seatsOf(layout).map(seat);
    for (const [i, a] of active.entries()) for (const b of active.slice(i + 1)) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 0.9, `${a.id} and ${b.id} are apart in one layout`);
    assert.equal(seat(headSeat(layout)!).table?.head, true);
  }
});

test('the tables sit side by side, and the chairs of two tables do not touch', () => {
  const axes = [...TABLE.axes].sort((a, b) => a - b);
  for (let i = 1; i < axes.length; i++) assert.ok(axes[i] - axes[i - 1] >= TABLE.width + 2.6, 'room for the chairs between two tables, and an aisle behind them');
  assert.ok(axes[0] - 1.75 > FLOOR.minZ + 2 && axes[axes.length - 1] + 1.75 < FLOOR.maxZ - 2, 'all three fit in the room, with the walls clear');
});

test('a table is as long as its team: slots, seats and boxes follow the layout', () => {
  assert.deepEqual(tableSides({ sides: 5, head: true }), [5]);
  assert.deepEqual(tableSides({ sides: 20, head: false }), [20]);
  assert.deepEqual(tableSides({ sides: 21, head: false }), [20, 1]);
  assert.deepEqual(tableSides({ sides: 58, head: true }), [18, 20, 20]);
  assert.deepEqual(layoutFor(6, true), { sides: 5, head: true });
  assert.deepEqual(layoutFor(6, false), { sides: 6, head: false });
  assert.deepEqual(layoutFor(0, true), { sides: 0, head: false });
  assert.equal(layoutFor(500, true).sides, TABLE_CAPACITY - 2, 'more than the tables seat is cut off');
  assert.equal(slotsFor(0), 1);
  assert.equal(slotsFor(7), 4);
  const short = tableBoxes({ sides: 4, head: false })[0], long = tableBoxes({ sides: 16, head: false })[0];
  assert.ok(Math.abs(long.maxX - long.minX - 4 * (short.maxX - short.minX)) < 1e-9, 'four times the people, four times the table');
  assert.equal(long.minX, short.minX, 'it grows from the west end');
  const withHead = tableBoxes({ sides: 4, head: true })[0];
  assert.ok(Math.abs(withHead.maxX - short.maxX - TABLE.headDepth) < 1e-9, 'the head seat adds its end of the table');
  // The lobby seats nobody: no stub of a table is left standing there.
  assert.deepEqual(tableBoxes(layoutFor(0, false)), [], 'a table for nobody is no table');
  assert.equal(tableBoxes(layoutFor(1, true)).length, 1, 'a lone manager still has the head of a table');
});

test('the seats of a layout come from the middle outward with no gaps', () => {
  for (const sides of [1, 2, 5, 6, 16, 17, 20, 21, 33, 40, 60]) {
    const layout: TableLayout = { sides, head: sides % 2 === 1 };
    const order = seatOrder(layout);
    assert.equal(order.length, sides);
    assert.equal(new Set(order).size, sides);
    assert.equal(seatsOf(layout).length, sides + (layout.head ? 1 : 0));
    for (let table = 1; table <= tableSides(layout).length; table++) {
      const mine = order.filter((id) => seat(id).table?.n === table);
      const slots = [...new Set(mine.map((id) => seat(id).x))].sort((a, b) => a - b);
      assert.equal(slots.length, slotsFor(tableSides(layout)[table - 1]));
      slots.forEach((x, i) => assert.ok(Math.abs(x - slots[0] - i * TABLE.pitch) < 1e-9, 'slots are one after the other'));
      // Walking the order outward, each seat is no nearer the middle than the one before.
      const middle = (slots[0] + slots[slots.length - 1]) / 2;
      const away = mine.map((id) => Math.abs(seat(id).x - middle));
      away.forEach((a, i) => i && assert.ok(a >= away[i - 1] - 1e-9, `${mine[i]} is no nearer the middle than ${mine[i - 1]}`));
    }
  }
});

test('people can walk to every seat and out again, round the table, at every size', () => {
  for (const sides of [0, 1, 5, 16, 20, 21, 40, 60]) {
    const layout: TableLayout = { sides, head: true };
    const nav = officeNav(layout);
    for (const id of seatsOf(layout)) {
      const d = seat(id);
      const { x: hx, z: hz } = deskSeat(d, 0.95);
      assert.ok(nav.walkable(...nav.nearestWalkable([hx, hz])), `${id}: somewhere to stand beside it`);
      for (const [name, way] of [['in', wayIn(d, layout)], ['out', wayHome(d, layout).slice(1, -3)]] as const) {
        assert.ok(way.length >= 2, `${id}: a way ${name}`);
        // The short hop between the chair and the aisle apart, every step of it is in the clear.
        for (let i = 1; i < way.length - 1; i++) {
          const [a, b] = [way[i - 1], way[i]];
          const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.25);
          for (let k = 0; k <= steps; k++) {
            const at: [number, number] = [a[0] + ((b[0] - a[0]) * k) / steps, a[1] + ((b[1] - a[1]) * k) / steps];
            // The route cuts a corner by up to a quarter cell: never further into something.
            const clear = nav.nearestWalkable(at);
            assert.ok(Math.hypot(clear[0] - at[0], clear[1] - at[1]) < 0.4, `${id}: the way ${name} goes through something near ${a}→${b}`);
          }
        }
      }
    }
  }
});

test('changing seats is a walk beside the chairs, to the chair you are going to', () => {
  const layout: TableLayout = { sides: 17, head: true };
  const nav = officeNav(layout);
  const ids = seatsOf(layout);
  for (const [a, b] of [[ids[0], ids[ids.length - 1]], [ids[1], ids[2]], [ids[3], ids[4]], [ids[ids.length - 1], ids[0]]]) {
    const way = nav.wayBetween(seat(a), seat(b));
    assert.ok(way.length >= 3, 'out into the aisle, along it, and in');
    const last = way[way.length - 1];
    const [hx, hz] = [Math.round(last[0] * 100), Math.round(last[1] * 100)];
    const beside = [-1, 1].map((s) => { const d = seat(b); return [Math.round((d.x + Math.cos(d.rotY) * s * 0.7 + Math.sin(d.rotY) * 0.95) * 100), Math.round((d.z - Math.sin(d.rotY) * s * 0.7 + Math.cos(d.rotY) * 0.95) * 100)]; });
    assert.ok(beside.some(([x, z]) => x === hx && z === hz), `${b}: it ends beside the chair`);
  }
  assert.ok(route([8.5, -10], [-14, 4], layout).length >= 2, 'the way from the elevator to the far end of the room round the table');
});

// ---- who sits where --------------------------------------------------------------------------------

const people = (kinds: string, manager = -1): Sitter[] => [...kinds].map((k, i) => ({ id: `p${i}`, kind: k === 'w' ? 'working' : k === 'q' ? 'waiting' : 'rest', manager: i === manager }));

test('arrange: the manager has the head, workers the middle, those waiting the seats beside them', () => {
  const { layout, seats } = arrange(people('rrqqwwwwrr', 0));
  assert.deepEqual(layout, { sides: 9, head: true });
  assert.equal(seats.get('p0'), headSeat(layout));
  const dist = (id: string) => Math.abs(seat(seats.get(id)!).x - (TABLE.startX + 2 * TABLE.pitch));
  const worst = (ids: string[]) => Math.max(...ids.map(dist));
  const best = (ids: string[]) => Math.min(...ids.map(dist));
  assert.ok(worst(['p4', 'p5', 'p6', 'p7']) <= best(['p2', 'p3']) + 1e-9);
  assert.ok(worst(['p2', 'p3']) <= best(['p1', 'p8', 'p9']) + 1e-9);
});

test('arrange: nobody who is where they should be moves, whoever else comes and goes', () => {
  const first = arrange(people('wwwwwqqrrrrrr'));
  const sitting = (kinds: string, keep: Map<string, string>) => people(kinds).map((p) => ({ ...p, seat: keep.get(p.id) }));
  // The last of them goes idle: only the people at the edges of the stretches move.
  const second = arrange(sitting('wwwwrqqrrrrrr', first.seats));
  const moved = [...first.seats].filter(([id, s]) => second.seats.get(id) !== s).map(([id]) => id);
  assert.ok(moved.includes('p4'), 'the one who went idle moves');
  assert.ok(moved.length <= 3, `only a few move: ${moved}`);
  // The same again: nobody moves.
  const third = arrange(sitting('wwwwrqqrrrrrr', second.seats));
  assert.deepEqual(Object.fromEntries(third.seats), Object.fromEntries(second.seats));
});

test('arrange: more managers than one head seat, and more people than the tables seat', () => {
  const two = arrange([...people('ww', 0), { id: 'm2', kind: 'working', manager: true }]);
  assert.equal([...two.seats.values()].filter((s) => isHeadSeat(s)).length, 1);
  assert.equal(new Set(two.seats.values()).size, 3);
  const all = arrange(people('w'.repeat(TABLE_CAPACITY + 5)));
  assert.equal(all.seats.size, TABLE_CAPACITY, 'with no head, the sides are what there is');
});

test('managers, tab labels and maps without the table', () => {
  assert.equal(isManager({ name: 'mgr-x', pane_id: 'p', workspace_id: 'w' }), true);
  assert.equal(isManager({ name: 'x', display_agent: 'acme 工程经理', pane_id: 'p', workspace_id: 'w' }), true);
  assert.equal(isManager({ name: 'x', pane_id: 'p', workspace_id: 'w' }, '工程经理'), true);
  assert.equal(isManager({ name: 'manager-x', display_agent: '开发', pane_id: 'p', workspace_id: 'w' }, '开发'), false);
  assert.deepEqual([...tabLabels('{"result":{"tabs":[{"tab_id":"w:t1","label":"工程经理"},{"tab_id":"w:t2"},{"label":"x"}]}}')], [['w:t1', '工程经理']]);
  for (const bad of ['', 'nope', '{"result":null}', '[]']) assert.equal(tabLabels(bad).size, 0, `no labels from ${JSON.stringify(bad)}`);
  const desks = ['desk-1', 'desk-2', 'desk-3'];
  const seats = mapSeats(desks, [{ id: 'a', seat: 'desk-2' }, { id: 'b' }, { id: 'c', seat: 'desk-2' }, { id: 'd', seat: 'table-1-head' }]);
  assert.deepEqual(Object.fromEntries(seats), { a: 'desk-2', b: 'desk-1', c: 'desk-3' }, 'a taken or unknown seat gives way, and a map with too few desks seats no more');
});
