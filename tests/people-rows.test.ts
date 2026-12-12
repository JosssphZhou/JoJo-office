import test from 'node:test';
import assert from 'node:assert/strict';
import { displayName, peopleRows } from '../src/client/ui/people-rows.js';
import type { PeerInfo } from '../src/shared/protocol.js';

function peer(id: string, name: string, more: Partial<PeerInfo> = {}): PeerInfo {
  return { id, name, color: '#fff', look: { skin: 0, hair: 0, style: 0 }, x: 0, y: 0, z: 0, rotY: 0, moving: false, voice: false, muted: false, sharing: false, ...more };
}

test('the same person on two tabs is one row, standing for the tab you are on', () => {
  const rows = peopleRows([peer('b', 'Demo Boss', { floor: 'agent-office' }), peer('a', 'Demo Boss'), peer('g', 'Guest')], 'a');
  assert.deepEqual(rows.map((r) => [r.peer.id, r.ids.length]), [['a', 2], ['g', 1]]);
});

test("someone else's two tabs are one row, standing for the one on your floor", () => {
  const near = (p: PeerInfo) => p.floor === 'here';
  const rows = peopleRows([peer('me', 'Ann'), peer('b1', 'Bo', { floor: 'up' }), peer('b2', 'Bo', { floor: 'here' })], 'me', near);
  assert.deepEqual(rows.map((r) => [r.peer.id, r.ids]), [['me', ['me']], ['b2', ['b1', 'b2']]]);
});

test("a visitor who types the boss's name keeps a row of their own", () => {
  const rows = peopleRows([peer('boss', 'Demo Boss'), peer('v', 'Demo Boss', { visitor: { terminals: false } })], 'boss');
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.find((r) => r.ids.includes('v'))!.ids, ['v']);
});

test('a page without an account never joins the row of an account with the same name', () => {
  const rows = peopleRows([peer('acct', 'Kim', { account: true }), peer('pw', 'Kim')], 'x');
  assert.equal(rows.length, 2);
});

test("the office's stand-in names are in the page's language, a chosen name is left alone", () => {
  // The tests run with the browser language set to Chinese (tests/support).
  assert.equal(displayName('Guest'), '访客');
  assert.equal(displayName('Guest 3fa'), '访客 3fa');
  assert.equal(displayName('Guesthouse'), 'Guesthouse');
  assert.equal(displayName('Demo Boss'), 'Demo Boss');
});
