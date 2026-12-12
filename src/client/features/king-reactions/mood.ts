/**
 * Which face the king shows, kept apart from what makes it change. A face holds one of the lasting
 * expressions while its reason lasts (thinking on the throne or the boss's chair, sleepy dozing at the
 * desk, else the smile) and plays the brief ones (a laugh, a surprise) over it, then goes back to
 * whatever it holds by then.
 */
import type { KingFace } from '../../world/character/person-king-face';

export type Expression = Parameters<KingFace['set']>[0];
export type Lasting = Extract<Expression, 'smile' | 'think' | 'sleepy'>;
export type Brief = Extract<Expression, 'laugh' | 'surprise'>;

/** How long each brief expression stays up (ms). */
export const BRIEF_MS: Record<Brief, number> = { laugh: 2000, surprise: 1500 };

export class Mood {
  private hold: Lasting = 'smile';
  private brief: { expression: Brief; until: number } | null = null;
  /** What this face was last told to show; none yet for a face just put on. */
  shown: Expression | null = null;

  constructor(private face: Pick<KingFace, 'set'>) {}

  /**
   * A brief expression, from now. Told to the face every time, even over the same one: the face may
   * keep its own clock for it (the laugh's crescent eyes do), and a second laugh starts it over.
   */
  play(expression: Brief, now: number) {
    this.brief = { expression, until: now + BRIEF_MS[expression] };
    this.shown = expression;
    this.face.set(expression);
  }

  /** Each frame: what it holds now, and back to it once a brief one is over. */
  keep(hold: Lasting, now: number) {
    this.hold = hold;
    if (this.brief && now >= this.brief.until) this.brief = null;
    if (this.brief || this.shown === this.hold) return;
    this.shown = this.hold;
    this.face.set(this.hold);
  }
}

/**
 * The pending decisions already seen, from any of the places they show up (the boss's report queue,
 * the north wall's board, the castle's line), so the same one seen in two places is new only once.
 * The first look at each place on each floor is what was there already, not news.
 */
export class NewDecisions {
  private seen = new Set<string>();
  private looked = new Map<string, string | null>();

  /** Whether any of `ids`, as `source` lists them on `floor`, is one not seen before. */
  see(source: string, floor: string | null, ids: Iterable<string>): boolean {
    const first = !this.looked.has(source) || this.looked.get(source) !== floor;
    this.looked.set(source, floor);
    let fresh = false;
    for (const id of ids) {
      const key = sameDecision(id);
      if (this.seen.has(key)) continue;
      this.seen.add(key);
      if (!first) fresh = true;
    }
    return fresh;
  }
}

/** One hand-back's id the same wherever it comes from: the queue's `file`, the board's `decision-<file>`, the castle's `h-<file>`. */
export function sameDecision(id: string): string {
  const m = /^(?:decision-|h-)?([0-9a-f]{32})$/.exec(id);
  return m ? `file:${m[1]}` : id;
}
