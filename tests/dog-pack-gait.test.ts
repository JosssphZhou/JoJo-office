// A pack dog walks in the server's 50 ms steps (server/dog-pack-motion.ts), each sent to the page as a leg of its own
// that the page plays out with dogAt (shared/dog.ts). The next step often comes in a frame or two after the last one
// has ended. In that frame the dog used to count as already there: the page snapped it into what it was going to do
// on arrival (sniffing, lying, wagging) and back into its stride when the next step came, a one-frame flash of
// another pose several times a second (the boss's recording: a golden retriever galloping, standing up straight for
// one frame, galloping again). Between two steps it is still on its way; only a step that goes nowhere says it has
// got there, and that step always goes out to the page, or the page would keep it running on the spot.
import test from 'node:test';
import assert from 'node:assert/strict';
import { dogAt, type DogState } from '../src/shared/dog.js';
import { PACK_STEP_MS } from '../src/shared/dog-body.js';
import { PackMotion } from '../src/server/dog-pack-motion.js';

/** A dog trotting across the open floor to lie down at the far side. */
const trot = (breed: DogState['breed'], from: [number, number], to: [number, number]): DogState =>
  ({ name: breed, breed, coat: 0, path: [from, to], speed: 2.8, act: 'lie', elapsed: 0 });

test('between two of the server\'s steps a pack dog is still on its way; only a step that goes nowhere says it has got there', (t) => {
  t.mock.timers.enable({ apis: ['Date'] });
  const states = [
    trot('corgi_long', [8.5, -6], [8.5, -6]),
    // South of the north wall, clear of the meeting room's glass and its furniture.
    trot('golden', [6.5, -8.5], [12.5, -8.5]),
    trot('mameshiba', [9.5, -10], [9.5, -10]),
  ];
  const motion = new PackMotion(states, () => 0);
  const late = [0, PACK_STEP_MS / 2, PACK_STEP_MS + 8, PACK_STEP_MS + 17, 2 * PACK_STEP_MS].map((ms) => ms / 1000);
  let steps = 0;
  let arrived = false;
  for (let k = 0; k < 200 && !arrived; k++) {
    t.mock.timers.tick(PACK_STEP_MS);
    const news = motion.step(states);
    const step = motion.pose(1);
    assert.equal(step.coordinated, true);
    const [from, to] = step.path;
    const going = Math.hypot(to[0] - from[0], to[1] - from[1]) > 1e-6;
    if (!going) {
      // There: lying down where it went, facing the way it settled, and the page hears so.
      arrived = true;
      assert.equal(news, true, 'the step where it stops goes out to the page');
      for (const s of late) assert.equal(dogAt(step, s).moving, false, `arrived, ${s * 1000} ms into a step that goes nowhere`);
      break;
    }
    steps++;
    const heading = Math.atan2(to[0] - from[0], to[1] - from[1]);
    for (const s of late) {
      const p = dogAt(step, s);
      assert.equal(p.moving, true, `step ${k}: still on its way ${s * 1000} ms after the step began (the next one hasn't come)`);
      assert.ok(Math.abs(Math.atan2(Math.sin(p.heading - heading), Math.cos(p.heading - heading))) < 1e-9, `step ${k}: facing the way it goes`);
    }
    // Past the end of the step it waits at the step's end, never beyond the spot the server checked.
    const after = dogAt(step, 2 * PACK_STEP_MS / 1000);
    assert.ok(Math.hypot(after.x - to[0], after.z - to[1]) < 1e-9, `step ${k}: waits at the end of its step`);
  }
  assert.ok(steps > 20, `the golden retriever trotted a good way (${steps} steps)`);
  assert.ok(arrived, 'and got there');
});

// A dog on its way to sniff at a spot another dog has since lain down on: every way there goes into the other dog,
// so its steps go nowhere until it gives that spot up (1.5 s). Such a step used to say it had got there, so the page
// put it into its sniff halfway, or into lying down on a way to rest, and back into its stride.
test('a pack dog held up on its way stands while it waits, not doing what it went to do', (t) => {
  t.mock.timers.enable({ apis: ['Date'] });
  const spot: [number, number] = [9.25, -1.5];
  const start: [number, number] = [9.25, -1.5 - 1.47];
  const states: DogState[] = [
    { name: '不理', breed: 'corgi_long', coat: 0, path: [start, spot], speed: 2.8, act: 'sniff', elapsed: 0 },
    { name: '大脚', breed: 'golden', coat: 0, path: [spot, spot], speed: 0, act: 'lie', elapsed: 0 },
    { name: '菠萝', breed: 'mameshiba', coat: 0, path: [[-16, 9.7], [-16, 9.7]], speed: 0, act: 'lie', elapsed: 0 },
  ];
  const motion = new PackMotion(states, () => 0);
  t.mock.timers.tick(PACK_STEP_MS);
  motion.step(states);
  const [corgi, golden] = motion.bodies;
  // Its corner was picked before the golden retriever lay down there.
  corgi.at = start; corgi.way = [spot];
  golden.at = spot; golden.way = [];
  let waits = 0;
  let gaveUp = false;
  for (let k = 0; k < 60 && !gaveUp; k++) {
    t.mock.timers.tick(PACK_STEP_MS);
    const news = motion.step(states);
    const step = motion.pose(0);
    const [from, to] = step.path;
    assert.ok(Math.hypot(to[0] - from[0], to[1] - from[1]) < 1e-6, `tick ${k}: it can't get any nearer`);
    if (corgi.way.length) {
      waits++;
      assert.equal(step.act, 'stand', `tick ${k}: it waits standing, not sniffing halfway`);
    } else {
      gaveUp = true;
      assert.equal(step.act, 'sniff', 'once it gives the spot up, it sniffs where it is');
      assert.equal(news, true, 'and the page hears so, or it would go on standing there');
    }
  }
  assert.ok(waits >= 20, `held up for a while (${waits} steps)`);
  assert.ok(gaveUp, 'and then it gives that spot up');
});
