import test from 'node:test';
import assert from 'node:assert/strict';
import { installPetMood } from '../src/client/features/petmood/index.js';
import { store } from '../src/client/state/index.js';
import type { Ctx } from '../src/client/core/context.js';
import type { DogState } from '../src/shared/dog.js';

test('Buli shows changing moods and resting states without repeating a thought for keyword wags', t => {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const ticks: (() => void)[] = [];
  const lines: string[] = [];
  const ctx = { inOffice: () => true, ticks: { add: (_: unknown, fn: () => void) => ticks.push(fn) } } as unknown as Ctx;
  installPetMood(ctx, { dog: { say: (_: string, text: string) => lines.push(text) }, cat: { say() {} } } as never);
  const dog: DogState = { name: '不理', coat: 7, breed: 'corgi_long', path: [[0, 0]], speed: 1, elapsed: 0, act: 'sit', feeling: { mood: 'happy', trigger: 'returned', place: 'stay', confidence: 1 } };
  const update = (act: DogState['act']) => { dog.act = act; store.dog = dog; store.emit('dog'); ticks.forEach(fn => fn()); };
  update('sit');
  assert.deepEqual(lines, ['有好消息，我摇尾巴啦']);
  for (let i = 0; i < 10; i++) { now += 1000; update('wag'); update('sit'); }
  assert.equal(lines.length, 1, 'keyword reactions do not refresh or replace the thought');
  now = 21_000;
  update('lie');
  assert.equal(lines.at(-1), '趴着休息', 'the current resting state gets a turn after the thought');
  dog.feeling = { ...dog.feeling!, mood: 'bored', trigger: 'routine' };
  now = 22_000;
  update('lie');
  assert.equal(lines.at(-1), '怎么都没人，大家去哪了', 'a genuinely different mood appears immediately');
  now = 43_000;
  update('sniff');
  assert.equal(lines.at(-1), '到处闻闻');
  const count = lines.length;
  dog.feeling = { ...dog.feeling, place: 'door' };
  now = 44_000;
  update('wag');
  assert.equal(lines.length, count, 'a changed destination cannot repeat the same mood text');
  store.dog = null;
  store.emit('dog');
});
