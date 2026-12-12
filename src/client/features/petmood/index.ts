import type { Ctx } from '../../core/context';
import type { Parts } from '../../core/parts';
import { store } from '../../state';
import { feelingKey, thoughtOf } from './words';
import { legSeconds } from '../../../shared/dog';
import { DogThoughts } from './dog-thoughts';

/** How long a pet's thought stays in its bubble when JEV has said something new. */
const THOUGHT_SECONDS = 20;

export type PetMoodParts = Pick<Parts, 'dog' | 'cat'>;

/**
 * How the pets feel, as the office's JEV decides it (server/petmood/): this puts what it is thinking in a
 * bubble over its head when that changes, and the hint bar shows its mood in one word when you look at it
 * (`feelingParts`).
 */
export function installPetMood(ctx: Ctx, parts: PetMoodParts) {
  const thoughts = new DogThoughts((...args) => parts.dog.say(...args));
  const updateDog = () => {
    const dog = store.dog;
    const now = performance.now();
    thoughts.update(dog, now, !dog || now - store.dogStart >= legSeconds(dog) * 1000);
  };
  store.on('dog', updateDog);
  ctx.ticks.add('others', () => { if (ctx.inOffice()) updateDog(); });
  const seen = { cat: '' };
  for (const pet of ['cat'] as const) {
    store.on(pet, () => {
      const f = store[pet]?.feeling;
      const key = feelingKey(f);
      if (key === seen[pet]) return;
      seen[pet] = key;
      if (f) parts[pet].say('mood', thoughtOf(pet, f), THOUGHT_SECONDS);
    });
  }
}
