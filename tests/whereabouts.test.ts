import test from 'node:test';
import assert from 'node:assert/strict';
import { whereabouts } from '../src/client/ui/whereabouts.js';
import { DANCE_FLOOR, ROOF_TABLES, SEATING } from '../src/shared/layout.js';
import type { PeerInfo } from '../src/shared/protocol.js';
import { ROOF } from '../src/shared/rooftop.js';

function peer(x: number, z: number, floor?: string, y = 0): PeerInfo {
  return { id: 'p', name: 'P', color: '#fff', look: { skin: 0, hair: 0, style: 0 }, x, y, z, rotY: 0, moving: false, voice: false, muted: false, sharing: false, floor };
}

test("the roof's corner over the meeting room is a tall table, not the meeting room", () => {
  const t = ROOF_TABLES.find((t) => t.x > 9 && t.z > 8)!;
  assert.equal(whereabouts(peer(t.x + 0.7, t.z, 'agent-office')), '在会议室');
  assert.equal(whereabouts(peer(t.x + 0.7, t.z, ROOF)), '在高桌旁');
});

test('up on the roof, the dance floor and the bar have their own words, and the rest none', () => {
  assert.equal(whereabouts(peer((DANCE_FLOOR.minX + DANCE_FLOOR.maxX) / 2, (DANCE_FLOOR.minZ + DANCE_FLOOR.maxZ) / 2, ROOF)), '在舞池');
  assert.equal(whereabouts(peer(11.5, 0, ROOF)), '在吧台');
  assert.equal(whereabouts(peer(0, 3, ROOF)), undefined);
  assert.equal(whereabouts({ ...peer(12, 0, ROOF), seat: 'roof-stool-3:0' }), '🪑 坐在吧凳上');
});

test('someone on the 2D view is on the 2D view, unless they have something open', () => {
  assert.equal(whereabouts({ ...peer(0, 0, 'agent-office'), lite: true }), '使用二维视图');
  assert.equal(whereabouts({ ...peer(0, 0, 'agent-office'), lite: true, doing: "💻 in Pixel's terminal" }), "💻 in Pixel's terminal");
});

test("whoever sits in any of the office's seats is said to sit there in the page's own words", () => {
  for (const seat of SEATING) {
    const said = whereabouts({ ...peer(seat.x, seat.z, 'agent-office', seat.y), seat: `${seat.id}:0` });
    assert.ok(said?.includes('坐在') && !/[A-Za-z]/.test(said), `${seat.id}: ${said}`);
  }
});
