import { tr, trf } from '../../i18n';
/**
 * What "a worker needs you" works out with nothing to draw: who just started asking, what the banner
 * says about them, and when to ring again. No three.js and no page here, so the tests run it as it is.
 */
import type { WorkerInfo, WorkerStatus } from '../../../shared/protocol';
import { titleOf } from '../../shared/worker-title';
import { askLine, waited } from '../../shared/waiting';

export { waited };

/** How long between reminders while a worker's still waiting on an answer nobody's looking at (ms). */
export const REMIND_EVERY = 30_000;

/** One wait of a worker's: asking something else later is another one. */
export const waitKey = (w: WorkerInfo) => `${w.id}@${w.waitingSince ?? w.createdAt}`;

/** Nobody has its terminal open, so nobody's answering it. */
export const unattended = (w: WorkerInfo) => w.viewers.length === 0;

export interface BannerText {
  /** The worker it takes you to: whoever has waited longest. */
  id: string;
  name: string;
  /** The whole line, for a screen reader: "Byte needs you", or "3 people are waiting for you". */
  title: string;
  /** The same line in two parts, shown apart: the bold one first (who, or how many), then what they are doing. */
  lead: string;
  action: string;
  /** What it's asking, or ''. */
  detail: string;
  /** How long it has waited, or '': its own badge beside the question. */
  waited: string;
  /** Changes whenever the banner would read differently. */
  key: string;
}

/** What the banner says about `asking` (longest first, see needingYou), or null with nobody to show. */
export function bannerText(asking: readonly WorkerInfo[], now: number): BannerText | null {
  const w = asking[0];
  if (!w) return null;
  const detail = askLine(w, Infinity);
  const since = waited(w.waitingSince, now);
  const name = titleOf(w);
  const many = asking.length > 1;
  // Several asking: the count leads, and the one N goes to first (whoever has waited longest) is named under it.
  const title = many ? trf("{0} people are waiting for you", asking.length) : trf("{0} needs you", name);
  const lead = many ? trf("{0} people", asking.length) : name;
  const action = many ? tr("are waiting for you") : tr("needs you");
  const ask = many ? [name, detail].filter(Boolean).join('\u2003') : detail;
  return { id: w.id, name, title, lead, action, detail: ask, waited: since, key: `${w.id}|${title}|${ask}|${since}` };
}

/** Tells a worker that has just stopped to ask something from one that was asking already when the page first saw it. */
export class Fresh {
  private last = new Map<string, WorkerStatus>();

  /** The workers that started needing you since the last look. */
  take(workers: ReadonlyMap<string, WorkerInfo>): WorkerInfo[] {
    const out: WorkerInfo[] = [];
    for (const w of workers.values()) {
      const before = this.last.get(w.id);
      this.last.set(w.id, w.status);
      if (before !== undefined && before !== w.status && w.status === 'needs_input') out.push(w);
    }
    // Gone, or on a floor you've left: new to the page if it comes back.
    for (const id of this.last.keys()) if (!workers.has(id)) this.last.delete(id);
    return out;
  }
}

/** When to ring again: every REMIND_EVERY for as long as someone's asking and nobody's at its terminal. */
export class Reminders {
  private last = 0;
  private waiting = false;

  /** The alarm just rang: the next reminder is a whole wait away. */
  rang(now: number) {
    this.last = now;
    this.waiting = true;
  }

  /** Nobody the last wait was for is here any more (you've changed floors): the next one starts from scratch. */
  quiet() {
    this.waiting = false;
  }

  /** Whether to ring now, for `asking` (the workers that need you). Says yes once per wait. */
  due(asking: readonly WorkerInfo[], now: number): boolean {
    if (!asking.some(unattended)) {
      this.waiting = false;
      return false;
    }
    // Someone's asking again (or was when the page came up): the wait starts here, quietly.
    if (!this.waiting) {
      this.rang(now);
      return false;
    }
    if (now - this.last < REMIND_EVERY) return false;
    this.last = now;
    return true;
  }
}
