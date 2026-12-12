// The board agents' kiosks are down (BOARD_KIOSKS in shared/board-kiosks.ts): no kiosk, lectern or console on any
// map, their spots are open floor, and the boards they stood by stay up and open their lists in the herdr
// observer and the visitor office. tests/browser/board-kiosks.mjs checks the same in a real page.
import test from 'node:test';
import assert from 'node:assert/strict';

import { STATIONS } from '../src/shared/layout.js';
import { OFFICE_NAV, NavGrid } from '../src/shared/nav.js';
import { STOPS } from '../src/shared/flow.js';
import { BUILTIN_MAPS, planMap, planOf } from '../src/shared/maps/index.js';
import { DESK_KEYS, hiddenWhenObserving, interactionAvailable } from '../src/client/interaction.js';

import type { GhIssue } from '../src/shared/protocol.js';
import type { Interactable } from '../src/client/world/types.js';

const BOARDS = ['issues', 'pulls', 'queue'] as const;
const keys = Object.values(DESK_KEYS);
const at = (kind: string) => ({ kind, x: 0, z: 0, radius: 1 }) as Interactable;

test('the kiosks are off, and no map puts one up: not the office, the castle or the station', () => {
  for (const plan of [planOf('office'), ...BUILTIN_MAPS.map((c) => planMap(c))]) {
    assert.deepEqual(plan.stations, [], `${plan.id} puts up no kiosk`);
    for (const b of BOARDS) assert.ok(plan.boards[b], `${plan.id} keeps its ${b} board`);
  }
});

test('where each kiosk stood is open floor, and nothing sends anyone to stand there', () => {
  for (const k of STATIONS) {
    assert.ok(OFFICE_NAV.walkable(k.x, k.z), `${k.id}: the kiosk's spot in the office`);
    assert.ok(OFFICE_NAV.walkable(k.x, k.z - 0.6), `${k.id}: the agent's spot behind it`);
  }
  assert.deepEqual(STOPS.filter((s) => / agent$/.test(s.name)), []);
  for (const c of BUILTIN_MAPS) {
    const plan = planMap(c);
    const nav = new NavGrid(plan.bounds, plan.obstacles!);
    for (const kind of BOARDS) {
      const p = c.stations[kind];
      assert.ok(nav.walkable(p.x, p.z), `${c.id}: where its ${kind} lectern or console stood`);
    }
  }
});

test('watching herdr and visiting, each board opens its list with E and offers nothing else', () => {
  const note = { number: 11, title: 'x' } as GhIssue;
  for (const visitor of [false, true]) {
    const state = { room: false, note: null, carrying: false, observer: true, visitor };
    for (const b of BOARDS) {
      assert.equal(hiddenWhenObserving(b), false, b);
      assert.deepEqual(keys.filter((k) => interactionAvailable(at(b), k, state)), ['E'], `${b} (visitor ${visitor})`);
    }
    // A note drawn on the issues board from the list is not a card to take or open.
    assert.deepEqual(keys.filter((k) => interactionAvailable(at('issues'), k, { ...state, note })), ['E']);
  }
  // The office of its own still opens its boards as before.
  for (const b of BOARDS) assert.equal(interactionAvailable(at(b), 'E', { room: false, note: null, carrying: false }), true, b);
});
