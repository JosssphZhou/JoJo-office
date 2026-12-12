import type { DogState } from '../../../shared/dog';
import { tr } from '../../i18n';
import { thoughtOf } from './words';

const THOUGHT_SECONDS = 20;
const STATE_SECONDS = 8;

/** A new mood speaks first; afterwards the dog's actual resting or sniffing state gets a turn.
 * Keyword wags carry no thought, and changing a mood's trigger or destination cannot repeat its line. */
export class DogThoughts {
  private mood = '';
  private state = '';
  private nextAt = 0;

  constructor(private say: (kind: string, text: string, seconds: number) => void) {}

  update(dog: DogState | null, now: number, arrived: boolean) {
    if (!dog) {
      this.mood = this.state = '';
      this.nextAt = 0;
      return;
    }
    const mood = dog.feeling?.mood ?? '';
    if (mood !== this.mood) {
      this.mood = mood;
      this.state = '';
      if (dog.feeling) {
        this.say('mood', thoughtOf('dog', dog.feeling), THOUGHT_SECONDS);
        this.nextAt = now + THOUGHT_SECONDS * 1000;
        return;
      }
    }
    if (!arrived || now < this.nextAt || dog.act === this.state) return;
    const text = dog.act === 'sit' ? tr('sitting')
      : dog.act === 'lie' ? tr('lounging')
      : dog.act === 'sniff' ? tr('sniffing around')
      : dog.act === 'nap' ? tr('So sleepy, five more minutes') : '';
    if (!text) return;
    this.state = dog.act;
    this.say('mood', text, STATE_SECONDS);
    this.nextAt = now + THOUGHT_SECONDS * 1000;
  }
}
