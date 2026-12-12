import { tr, trf } from '../i18n';
/**
 * How a waiting worker is described: what it's asking and for how long. The needs-you banner, the
 * count in the top left corner and the staff card all say it the same way. No three.js and no page here.
 */
import type { WorkerInfo } from '../../shared/protocol';

/** The longest question the banner and the count show, in characters. */
const ASK_CHARS = 90;

/** How long it has waited: "just now" in the first minute, then "4 min", "1 h 05 min". Empty when it isn't known since when. */
export function waited(since: number | undefined, now: number): string {
  if (since === undefined) return '';
  const min = Math.floor((now - since) / 60_000);
  if (min < 1) return tr("just now");
  return min < 60 ? trf("{0} min", min) : trf("{0} h {1} min", Math.floor(min / 60), String(min % 60).padStart(2, '0'));
}

/** What it's asking, on one line and cut short, or '' when nothing is known of it. A permission says so, since the command alone doesn't. */
export function askLine(w: Pick<WorkerInfo, 'activity' | 'asking'>, limit = ASK_CHARS): string {
  const ask = w.activity?.replace(/\s+/g, ' ').trim();
  if (!ask) return '';
  const line = ask.length > limit ? `${ask.slice(0, limit - 1)}…` : ask;
  return w.asking === 'permission' ? trf("Wants permission: {0}", line) : line;
}
