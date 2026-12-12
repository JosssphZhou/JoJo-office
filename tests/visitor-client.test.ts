// What the page offers a visitor (shared/visitor.ts): at a desk, a look and nothing else, no board or
// shelf that reads the office's machine, and a controls list without what isn't there. And voice
// chat's defaults, which are the same in every office: push to talk, on V.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DESK_KEYS, hiddenWhenVisiting, interactionAvailable } from '../src/client/interaction.js';
import { loadSettings } from '../src/client/state/persist.js';
import { HELP_ROWS, VISITOR_HELP_ROWS, helpRowId } from '../src/client/ui/help.js';
import { gateLevel } from '../src/client/voice.js';
import { NO_FEATURES, withFeatures } from '../src/shared/features.js';
import type { WorkerInfo } from '../src/shared/protocol.js';
import { withVisitor } from '../src/shared/visitor.js';
import type { Interactable } from '../src/client/world/types.js';

const worker = { id: 'demo-1', kind: 'agent', status: 'needs_input', createdBy: 'herdr' } as WorkerInfo;
const at = (kind: string, more: Partial<Interactable> = {}) => ({ kind, x: 0, z: 0, radius: 1, ...more }) as Interactable;
const keys = Object.values(DESK_KEYS);

test('at an employee\'s desk a visitor can open the card and nothing else: no prompt, no shell, no sign, no sending home', () => {
  const visitor = { room: false, note: null, carrying: false, observer: true, visitor: true };
  const desk = at('desk', { deskId: 'desk-1' });
  assert.deepEqual(keys.filter((k) => interactionAvailable(desk, k, { ...visitor, worker })), ['E']);
  assert.deepEqual(keys.filter((k) => interactionAvailable(desk, k, visitor)), [], 'an empty desk offers nothing');
  assert.deepEqual(keys.filter((k) => interactionAvailable(at('station', { deskId: 'station-pulls' }), k, visitor)), ['E'], 'a board robot shows its list');
  // The same desk in the boss's own office still takes his keys.
  const boss = { room: false, note: null, carrying: false, observer: true, worker };
  assert.ok(['E', 'P', 'X', 'L'].every((k) => interactionAvailable(desk, k as (typeof keys)[number], boss)));
});

test('a visitor is shown no way to the boards and shelves that read the office\'s machine, the pictures or the TV', () => {
  const visitor = { room: false, note: null, carrying: false, observer: true, visitor: true };
  for (const kind of ['services', 'bookshelf', 'decor', 'tv', 'expand']) {
    assert.deepEqual(keys.filter((k) => interactionAvailable(at(kind, { decorId: 'd1' }), k, visitor)), [], kind);
  }
  // The issues, PR and queue boards open their demo lists, read-only (the kiosks are down, see BOARD_KIOSKS).
  for (const kind of ['issues', 'pulls', 'queue']) assert.deepEqual(keys.filter((k) => interactionAvailable(at(kind), k, visitor)), ['E'], kind);
  // The meeting room opens to be read: its reviews are the demo's (server/visitor/demo/reviews.ts).
  assert.deepEqual(keys.filter((k) => interactionAvailable(at('meeting'), k, visitor)), ['E']);
  for (const kind of ['services', 'bookshelf', 'decor', 'tv']) assert.ok(hiddenWhenVisiting(kind), kind);
  // What a visit is for stays: the elevator, the games, the pets, somewhere to sit.
  for (const kind of ['elevator', 'gong', 'jukebox', 'coffee', 'dog', 'cat', 'ball', 'telescope']) {
    assert.ok(!hiddenWhenVisiting(kind), kind);
    assert.ok(interactionAvailable(at(kind), 'E', visitor), kind);
  }
});

test('the visitor\'s controls list leaves out every key that starts, changes or types into something', () => {
  const listed = VISITOR_HELP_ROWS.map(([key]) => helpRowId(key));
  for (const key of ['P', 'C', 'B', 'R', 'X', 'L', 'F', 'O', 'Q', 'icon:bot', 'icon:square-pen', 'icon:construction', 'icon:sparkles', 'icon:gamepad-2', '/', 'Ctrl+Space']) assert.ok(!listed.includes(key), `${key} is not offered to a visitor`);
  for (const key of ['W A S D', 'V', 'M', 'T', 'icon:arrow-up-down', 'icon:dog', 'icon:cat']) assert.ok(listed.includes(key), `${key} is`);
  assert.ok(listed.length < HELP_ROWS.length);
  const said = VISITOR_HELP_ROWS.map(([, text]) => text).join('\n');
  assert.doesNotMatch(said, /hire|add a project|Settings can|Name it/i);
  assert.equal(new Set(listed).size, listed.length);
});

test('the visitor server\'s page says it is one, before anything else in it runs', () => {
  const page = withVisitor(withFeatures('<!doctype html><html><head><title>office</title></head><body></body></html>', NO_FEATURES));
  assert.match(page, /<head><script>window\.__OFFICE_VISITOR__=true;<\/script><script>window\.__OFFICE_FEATURES__=/);
  assert.equal(withVisitor('<p>no head</p>'), '<script>window.__OFFICE_VISITOR__=true;</script><p>no head</p>');
});

test('voice chat starts as push to talk on V, in every office, and an open mic\'s gate rises with its setting', () => {
  const s = loadSettings();
  assert.equal(s.pushToTalk, true);
  assert.equal(s.talkKey, 'KeyV');
  assert.equal(s.micDevice, '');
  assert.ok(s.micGate > 0 && s.micGate < 1);
  assert.ok(gateLevel(0) > 0 && gateLevel(0) < 0.02, 'at its lowest almost anything opens it');
  assert.ok(gateLevel(0.3) < gateLevel(0.6) && gateLevel(0.6) < gateLevel(1));
  assert.ok(gateLevel(1) <= 0.25, 'and at its highest a raised voice still does');
});
