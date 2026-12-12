import { trf } from '../../i18n';
// The numbers behind the fireworks, the banner and the smoke, kept apart from three.js so they can be tested:
// how long a banner's words can be, the line merges wait in, where a burst's sparks go and how they fade.

/** Most characters a banner shows of a title; longer ones are cut with an ellipsis. */
export const BANNER_CHARS = 26;

/** The words on the banner: 「已合并 #4」 and the title, the title cut to fit and the number never. */
export function bannerText(number: number | undefined, title: string): string {
  const t = title.trim().replace(/\s+/g, ' ');
  const chars = [...t];
  const short = chars.length > BANNER_CHARS ? chars.slice(0, BANNER_CHARS - 1).join('') + '…' : t;
  return number === undefined ? trf('Landed {0}', short) : trf('Merged #{0} {1}', number, short);
}

/**
 * Merges come one banner at a time: a second one that lands while a banner is flying waits for it, so the
 * words never overlap. A long queue (a day's merges arriving at once) keeps only the newest few.
 */
export class MergeQueue<T> {
  private waiting: T[] = [];
  constructor(private readonly most = 4) {}
  /** Adds one; returns the ones dropped to make room. */
  push(item: T): T[] {
    this.waiting.push(item);
    return this.waiting.length > this.most ? this.waiting.splice(0, this.waiting.length - this.most) : [];
  }
  next(): T | undefined {
    return this.waiting.shift();
  }
  get length(): number {
    return this.waiting.length;
  }
}

export interface Spark {
  /** Velocity in meters a second. */
  vx: number;
  vy: number;
  vz: number;
  /** Which of the burst's colors, as an index. */
  hue: number;
  /** Seconds it lives. */
  life: number;
}

/** The sparks of a burst: `n` of them thrown out in every direction at about `speed` m/s, `rand` giving numbers from 0 to 1. */
export function burstSparks(n: number, speed: number, hues: number, rand: () => number = Math.random): Spark[] {
  const out: Spark[] = [];
  for (let i = 0; i < n; i++) {
    // Evenly over a sphere, not bunched at its poles.
    const y = 1 - 2 * ((i + 0.5) / n);
    const ring = Math.sqrt(1 - y * y);
    const a = i * 2.399963 + rand() * 0.4;
    const s = speed * (0.55 + rand() * 0.6);
    out.push({ vx: Math.cos(a) * ring * s, vy: y * s, vz: Math.sin(a) * ring * s, hue: i % hues, life: 1.1 + rand() * 0.6 });
  }
  return out;
}

/** How bright a spark is `age` seconds in: full for a moment, then fading, with a flicker near the end. */
export function sparkLight(age: number, life: number, flicker = 0): number {
  if (age >= life) return 0;
  const k = age / life;
  const fade = k < 0.25 ? 1 : (1 - (k - 0.25) / 0.75) ** 1.4;
  return fade * (k > 0.6 ? 0.65 + 0.35 * flicker : 1);
}

/** How big a puff of smoke is `age` seconds in: it swells fast, then slowly. */
export function smokeSize(age: number, life: number, from: number, to: number): number {
  const k = Math.min(1, age / life);
  return from + (to - from) * (1 - (1 - k) ** 2);
}

/** How solid a puff of smoke is: it fades in at once and thins out as it goes. */
export function smokeAlpha(age: number, life: number, peak: number): number {
  const k = age / life;
  return k >= 1 ? 0 : peak * Math.min(1, age * 7) * (1 - k) ** 1.3;
}
