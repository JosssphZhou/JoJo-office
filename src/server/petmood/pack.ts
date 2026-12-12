import type { DogPackId } from '../../shared/dog.js';
import type { PetFeeling } from '../../shared/petmood.js';

/** One JEV decision and the same expiry/fallback rules, with each companion's temperament. */
export function companionFeeling(id: DogPackId, feeling?: PetFeeling): PetFeeling | undefined {
  if (!feeling) return undefined;
  const mood = id === 'dajiao' && feeling.trigger === 'returned' ? 'excited'
    : id === 'boluo' && feeling.mood === 'worried' && feeling.trigger === 'boss_away' ? 'calm'
    : feeling.mood;
  return { ...feeling, mood };
}
