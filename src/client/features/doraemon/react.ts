// Courier noticing you: come up to him and he stops, turns to you and waves; stay close and he holds out a
// cookie for you. He keeps his eyes on you while you're about. Yours alone, like the pocket: nobody else
// sees him wave at you.

import { YOU_KEEP } from './crowd';

/** Meters: nearer than this and he's seen you; further than LEAVE and you've gone. */
export const SEE = 3.2;
const LEAVE = 4.4;
/** Nearer than this beyond how near he lets you come (crowd.ts youKeep), for OFFER_AFTER seconds, and he holds a cookie out to you. */
const CLOSE = 0.9;
const OFFER_AFTER = 1;
/** Seconds a wave and holding the cookie out take, and how long before he does either again. */
export const WAVE_SECONDS = 2.4;
export const OFFER_SECONDS = 3.2;
const WAVE_AGAIN = 25;
const OFFER_AGAIN = 30;

/** How he's taking you this frame. */
export interface Reaction {
  /** How far into a wave and into holding the cookie out (0 to 1, 0 not doing it). */
  wave: number;
  offer: number;
  /** He's stopped where he is and is turning to face you. */
  hold: boolean;
  /** He's watching you. */
  look: boolean;
  /** The cookie left his hand this frame. */
  gave: boolean;
}

export class Greeter {
  private near = false;
  private waveAt = -1;
  private offerAt = -1;
  private nextWave = 0;
  private nextOffer = 0;
  private closeSince = -1;
  private given = false;

  /** `now` in seconds; `dist` from you; `free`: he's on his feet and could turn to you (not flying, not busy with the pocket); `keep`: how near he lets you come. */
  update(now: number, dist: number, free: boolean, keep = YOU_KEEP): Reaction {
    if (dist > LEAVE) this.near = false;
    else if (dist < SEE && !this.near) {
      this.near = true;
      if (free && now >= this.nextWave) {
        this.waveAt = now;
        this.nextWave = now + WAVE_AGAIN;
      }
    }
    if (dist < keep + CLOSE && free) {
      if (this.closeSince < 0) this.closeSince = now;
      if (now - this.closeSince >= OFFER_AFTER && now >= this.nextOffer && !this.waving(now)) {
        this.offerAt = now;
        this.given = false;
        this.nextOffer = now + OFFER_AGAIN;
      }
    } else this.closeSince = -1;
    const wave = this.waving(now) ? (now - this.waveAt) / WAVE_SECONDS : 0;
    const offering = this.offerAt >= 0 && now - this.offerAt < OFFER_SECONDS;
    const offer = offering ? (now - this.offerAt) / OFFER_SECONDS : 0;
    // Walk off, or start flying, and he lets it go: he won't hand it over to nobody.
    if (!free) {
      this.waveAt = -1;
      this.offerAt = -1;
    }
    const gave = offering && free && offer >= 0.75 && !this.given;
    if (gave) this.given = true;
    return { wave: free ? wave : 0, offer: free ? offer : 0, hold: free && (this.waving(now) || offering), look: this.near, gave };
  }

  private waving(now: number) {
    return this.waveAt >= 0 && now - this.waveAt < WAVE_SECONDS;
  }
}
