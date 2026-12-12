import test from 'node:test';
import assert from 'node:assert/strict';
import { dogAt, type DogState } from '../src/shared/dog.js';
import { DOG_RADII } from '../src/shared/dog-body.js';
import { PackMotion } from '../src/server/dog-pack-motion.js';
import type { Pt } from '../src/shared/nav.js';

const lap = (breed: DogState['breed'], from: Pt, to: Pt, back: Pt): DogState =>
  ({ name: breed, breed, coat: 0, path: [from, to, back, to], speed: 2.8, act: 'wag', elapsed: 0 });

// Taken from a recorded chase: the corgi and the black shiba each run for a lap corner that was
// picked while the other was far away, and now stands right in the way. They used to step left,
// right and back on alternate 50 ms ticks, so the page showed a dog flipping between its face and
// its back almost on the spot.
test('two dogs wedged on stale lap corners never flip round twice within a second', t => {
  t.mock.timers.enable({ apis: ['Date'] });
  const states = [
    lap('corgi_long', [8.9, -3.6], [12.25, -6.25], [13, -6.25]),
    lap('golden', [-16, 9.7], [-16, 9.7], [-15, 9.7]),
    lap('mameshiba', [9.4, -4.6], [9.25, -0.25], [9.25, .5]),
  ];
  const motion = new PackMotion(states, () => 0);
  t.mock.timers.tick(50);
  motion.step(states);
  const [corgi, , shiba] = motion.bodies;
  corgi.at = [8.9, -3.6]; corgi.way = [[12.25, -6.25]];
  shiba.at = [9.4, -4.6]; shiba.way = [[9.25, -.25]];
  const heading = (i: number) => dogAt(motion.pose(i), .025).heading;
  const last = [heading(0), heading(2)], turned = [-Infinity, -Infinity];
  for (let k = 0; k < 120; k++) {
    t.mock.timers.tick(50);
    motion.step(states);
    [0, 2].forEach((i, n) => {
      const h = heading(i), d = Math.abs(Math.atan2(Math.sin(h - last[n]), Math.cos(h - last[n])));
      if (d > 2) {
        assert.ok(k * 50 - turned[n] >= 1000, `dog ${i} turned right round again ${k * 50 - turned[n]} ms later`);
        turned[n] = k * 50;
      }
      last[n] = h;
    });
    const [p, q] = [motion.here(0), motion.here(2)];
    assert.ok(Math.hypot(p[0] - q[0], p[1] - q[1]) >= DOG_RADII.corgi_long + DOG_RADII.mameshiba - 1e-6, `bodies overlap at tick ${k}`);
  }
  const [p, q] = [motion.here(0), motion.here(2)];
  assert.ok(Math.hypot(p[0] - 12.25, p[1] + 6.25) < .5 && Math.hypot(q[0] - 9.25, q[1] + .25) < .5, `both dogs get past each other: ${p} ${q}`);
});
