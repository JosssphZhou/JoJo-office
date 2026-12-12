import { tr } from '../../i18n';
import { aside } from '../../core/hint';
import type { PetFeeling, PetMood } from '../../../shared/petmood';

// What a pet's feeling says in the browser's language. JEV picks from lists, so every line is here; the
// calls name their text outright so the dictionaries can be checked against them.

/** The one word for a pet's mood, in the hint bar when you look at it. */
export function moodWord(f: PetFeeling | undefined): string {
  switch (f?.mood) {
    case 'calm':
      return tr('Calm');
    case 'happy':
      return tr('Happy');
    case 'worried':
      return tr('Worried');
    case 'bored':
      return tr('Bored');
    case 'sleepy':
      return tr('Sleepy');
    case 'excited':
      return tr('Excited');
    default:
      return '';
  }
}

const DOG: Record<PetMood, () => string> = {
  calm: () => tr('All quiet, just how I like it'),
  happy: () => tr('Good news, wag wag'),
  worried: () => tr('Someone is waiting for you, please reply'),
  bored: () => tr('Nobody is around, where is everybody'),
  sleepy: () => tr('So sleepy, five more minutes'),
  excited: () => tr('Great news, I can not sit still'),
};

const CAT: Record<PetMood, () => string> = {
  calm: () => tr('Everything is fine, I am watching'),
  happy: () => tr('Not bad, purr'),
  worried: () => tr('Someone is stuck, I am keeping an eye on it'),
  bored: () => tr('Nothing to do, maybe I will groom'),
  sleepy: () => tr('Zzz, do not disturb'),
  excited: () => tr('Wow, even I am running laps'),
};

/** What it is thinking, in its own voice. */
export function thoughtOf(pet: 'dog' | 'cat', f: PetFeeling): string {
  return (pet === 'dog' ? DOG : CAT)[f.mood]();
}

/** A key that changes when what the pet says does, so the bubble is made once per change. */
export const feelingKey = (f: PetFeeling | undefined): string => (f ? `${f.mood}|${f.trigger}|${f.place}` : '');

/** The hint bar's one word for a pet you are looking at: its mood once JEV has said one, else what it is doing. What it thinks goes in the bubble over its head; why JEV thinks so stays out of sight. */
export function feelingParts(f: PetFeeling | undefined, doing: string) {
  const word = f ? moodWord(f) : doing;
  return word ? [aside(word)] : [];
}
