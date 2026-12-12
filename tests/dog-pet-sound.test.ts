import test from 'node:test';
import assert from 'node:assert/strict';
import { PetSound } from '../src/client/features/dog/pet-sound.js';

const pat = (elapsed: number, petBy = 'King') => ({ act: 'wag' as const, elapsed, petBy });

test('a dog never repeats a delayed snapshot or plays two pats within half a second', () => {
  const dog = new PetSound();
  assert.equal(dog.take(pat(0), 1000), true);
  assert.equal(dog.take(pat(100), 1300), false, 'same pat, 200 ms of message delay');
  assert.equal(dog.take(pat(0), 1400), false, 'new pat before the cooldown');
  assert.equal(dog.take(pat(110), 1510), false, 'a suppressed pat stays suppressed');
  assert.equal(dog.take(pat(0), 1600), true, 'a later distinct pat');
  assert.equal(dog.take(pat(550), 2350), false, 'later pack broadcast, delayed by 200 ms');
  assert.equal(dog.take(pat(1300), 3100), false, 'old pat on entering a floor');
  assert.equal(dog.take(pat(0), 3200), true);
});

test('one dog cooling down does not silence another dog, even with the same petter', () => {
  const first = new PetSound(), second = new PetSound();
  assert.equal(first.take(pat(0), 1000), true);
  assert.equal(second.take(pat(0), 1100), true);
  assert.equal(first.take(pat(0), 1400), false);
  assert.equal(second.take(pat(0), 1600), true, 'exactly 500 ms is allowed');
});

test('leaving wag and starting another pat plays again, while old entry snapshots stay quiet', () => {
  const dog = new PetSound();
  assert.equal(dog.take(pat(1500), 2000), false);
  assert.equal(dog.take({ act: 'stand', elapsed: 0 }, 2100), false);
  assert.equal(dog.take(pat(0), 2200), true);
  assert.equal(dog.take(pat(25), 2500), false);
  assert.equal(dog.take(pat(0, 'Other'), 2700), true);
});

test('pack movement elapsed resets cannot replay a stable pat, and an old entry is silent', () => {
  const dog = new PetSound();
  const pack = (petAt: number, petElapsed: number, elapsed: number) => ({ ...pat(elapsed), petAt, petElapsed, coordinated: true });
  assert.equal(dog.take(pack(12345, 0, 0), 1000), true);
  assert.equal(dog.take(pack(12345, 50, 40), 1300), false);
  assert.equal(dog.take(pack(12345, 600, 0), 1750), false, 'same pet across a new movement segment');
  assert.equal(dog.take(pack(12346, 0, 0), 1800), true, 'real new pat');
  assert.equal(dog.take(pack(12347, 0, 0), 2200), false, 'cooldown');
  assert.equal(dog.take(pack(12347, 300, 0), 2500), false, 'suppressed pat stays suppressed');
  const entered = new PetSound();
  assert.equal(entered.take(pack(12346, 1500, 0), 3000), false, 'real age, not movement age');
});
