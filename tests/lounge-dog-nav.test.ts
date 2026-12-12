import test from 'node:test';
import assert from 'node:assert/strict';
import { officeNav, type Pt } from '../src/shared/nav.js';
import { DOG_RADII } from '../src/shared/dog-body.js';
import type { TableLayout } from '../src/shared/long-table.js';
import { wardrobeShape } from '../src/shared/wardrobe-room.js';
import { Dog } from '../src/server/dog.js';
import { createDogPack } from '../src/server/dog-pack.js';
import { Court } from '../src/server/court.js';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Read from 4610's lobby plan on 2026-10-09: a lobby table shape, not wing 0.
const lobby: TableLayout = { sides: 0, head: false, dice: true, gacha: true, photo: true, bossCorner: true };

test('Buli can leave the lounge rug for the open lobby with its own body clearance', () => {
  const nav = officeNav(wardrobeShape(lobby, 'herdr-all'), DOG_RADII.corgi_long + .25);
  const from: Pt = [13.4, -1.25];
  const to: Pt = [8.37, -.33];
  assert.ok(nav.walkable(...from), 'the reported resting point is clear');
  assert.ok(nav.walkable(...to), 'the open lobby destination is clear');
  const way = nav.route(from, to, true);
  assert.deepEqual(way.at(-1), to, `the rug must connect to the lobby; route: ${JSON.stringify(way)}`);
  for (let i = 1; i < way.length; i++) assert.ok(nav.clearLine(way[i - 1], way[i]), 'each segment fits Buli');
  assert.deepEqual(nav.route(to, from, true).at(-1), from, 'Buli can return to the rug');
});

test('Buli leaves the rug on every floor shape, and the lobby fits every companion', () => {
  for (const shape of [0, 1, 2, wardrobeShape(lobby, 'herdr-all')]) {
    // Companions are only enabled in the lobby; Buli visits desk floors too.
    const breeds = typeof shape === 'number' ? ['corgi_long'] as const : ['corgi_long', 'golden', 'mameshiba'] as const;
    for (const breed of breeds) {
      const nav = officeNav(shape, DOG_RADII[breed] + .25);
      const from = nav.nearestWalkable([13.4, -1.25]);
      for (const to of [[8.37, -.33], [8, -9], [.25, 7.25]] as Pt[]) {
        const goal = nav.nearestWalkable(to);
        const way = nav.route(from, to, true);
        assert.deepEqual(way.at(-1), goal, `${breed} must leave the rug on ${JSON.stringify(shape)}`);
        for (let i = 1; i < way.length; i++) assert.ok(nav.clearLine(way[i - 1], way[i]));
      }
    }
  }
});

for (const king of [[8.4, -1.7], [-6, -8], [-4, 7]] as Pt[]) test(`called Buli leaves both resting companions to reach the caller at ${king}`, t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'] });
  t.mock.timers.tick(1_000_000);
  t.mock.method(Math, 'random', () => .5);
  const home = mkdtempSync(path.join(os.tmpdir(), 'lounge-dog-'));
  const shape = wardrobeShape(lobby, 'herdr-all');
  const dog = new Dog('herdr-all', home, { people: () => [], workers: () => [], send: () => {}, wing: () => shape });
  t.after(() => { dog.stop(); rmSync(home, { recursive: true, force: true }); });
  dog.social([13.4, -1.25], 'lie', 60_000);
  dog.companions = createDogPack(dog, 'herdr-all', { people: () => [], wing: () => shape, court: new Court(), ballChanged: () => {} }, true);
  const to: Pt = king[0] === 8.4 ? [8.37, -.33] : [king[0], king[1] + 1.4];
  assert.ok(dog.direct({ to: { at: to }, act: 'sit', hurry: true, call: true, holdMs: 60_000, feeling: { mood: 'happy', place: 'stay', confidence: 1 } }));
  for (let i = 0; i < 400; i++) t.mock.timers.tick(50);
  const at = dog.here();
  assert.ok(Math.hypot(at[0] - king[0], at[1] - king[1]) < 2, `Buli must reach within 2 m of the caller; stopped at ${at}`);
});
