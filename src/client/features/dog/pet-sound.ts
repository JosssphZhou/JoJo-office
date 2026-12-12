import type { DogState } from '../../../shared/dog';

/** Each Dog owns one gate: movement broadcasts must not replay an already heard pat. */
export class PetSound {
  private seenPet = -Infinity;
  private wasPet = false;
  private by: string | undefined;
  private elapsed = 0;
  private seenAt = -Infinity;
  private playedAt = -Infinity;

  take(state: Pick<DogState, 'act' | 'petBy' | 'elapsed' | 'petAt' | 'petElapsed' | 'coordinated'>, now: number): boolean {
    const pet = state.act === 'wag' && !!state.petBy;
    // Pack elapsed resets for each collision-checked movement segment, even during one pat.
    // Its independent pet identity survives these segments; the server also sends its true age.
    const fresh = state.petAt !== undefined ? state.petAt !== this.seenPet :
      (!this.wasPet || state.petBy !== this.by || (!state.coordinated &&
        (state.elapsed < this.elapsed || (state.elapsed === this.elapsed && now - this.seenAt >= 400))));
    if (state.petAt !== undefined) this.seenPet = state.petAt;
    this.wasPet = pet;
    this.by = state.petBy;
    this.elapsed = state.elapsed;
    this.seenAt = now;
    if (!pet || !fresh || (state.petElapsed ?? state.elapsed) >= 1000 || now - this.playedAt < 500) return false;
    this.playedAt = now;
    return true;
  }
}
