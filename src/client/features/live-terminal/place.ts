/**
 * Where a terminal's window is once it has been dragged or resized by hand (frame.ts), and remembering it: one place
 * for the owl's card, an employee's and a laptop's, kept in this browser across closing, reloading and restarting.
 * A browser that won't keep it opens the window at its default, as if it had never been touched.
 */

/** A window on the screen, in CSS pixels from its top left. */
export interface Rect { x: number; y: number; w: number; h: number }
export interface Size { w: number; h: number }
/** Which of the window's edges a drag takes (a corner is two), or the whole window, by its title bar. */
export type Edges = { l?: boolean; r?: boolean; t?: boolean; b?: boolean };

const KEY = 'agent-office.term-window';
/** The smallest it goes, or the screen where that is smaller. */
const MIN: Size = { w: 600, h: 400 };

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const least = (view: Size): Size => ({ w: Math.min(MIN.w, view.w), h: Math.min(MIN.h, view.h) });

/** `r` on a screen of `view`: shrunk in proportion where it is bigger than the screen, and moved back inside it. */
export function fitRect(r: Rect, view: Size): Rect {
  const min = least(view);
  const scale = Math.min(1, view.w / r.w, view.h / r.h);
  const w = Math.round(clamp(r.w * scale, min.w, view.w)), h = Math.round(clamp(r.h * scale, min.h, view.h));
  return { x: Math.round(clamp(r.x, 0, view.w - w)), y: Math.round(clamp(r.y, 0, view.h - h)), w, h };
}

/** The window `start` was, its `how` dragged by `dx`, `dy`: no smaller than 600 × 400 and not past the screen. */
export function dragRect(start: Rect, how: Edges | 'move', dx: number, dy: number, view: Size): Rect {
  if (how === 'move') return { ...start, x: clamp(start.x + dx, 0, view.w - start.w), y: clamp(start.y + dy, 0, view.h - start.h) };
  const min = least(view);
  let { x, y, w, h } = start;
  const right = x + w, bottom = y + h;
  if (how.r) w = clamp(w + dx, min.w, view.w - x);
  if (how.l) { x = clamp(x + dx, 0, right - min.w); w = right - x; }
  if (how.b) h = clamp(h + dy, min.h, view.h - y);
  if (how.t) { y = clamp(y + dy, 0, bottom - min.h); h = bottom - y; }
  return { x, y, w, h };
}

/** How far inside and outside the frame an edge can be taken, and how far along from a corner it takes the corner. */
const BAND = 8, CORNER = 20;

/** Which edges a press at `x`, `y` takes of the window `r`: none away from its frame. */
export function edgesAt(r: Rect, x: number, y: number): Edges | undefined {
  const l = x - r.x, right = r.x + r.w - x, t = y - r.y, b = r.y + r.h - y;
  if (Math.min(l, right, t, b) < -BAND) return undefined;
  const e: Edges = { l: l < BAND, r: right < BAND, t: t < BAND, b: b < BAND };
  if (e.t || e.b) { e.l ||= l < CORNER; e.r ||= right < CORNER; }
  if (e.l || e.r) { e.t ||= t < CORNER; e.b ||= b < CORNER; }
  return e.l || e.r || e.t || e.b ? e : undefined;
}

const local = () => window.localStorage;

/** The window as it was last left, or nothing: never touched, or the browser won't say. */
export function readRect(storage: () => Storage = local): Rect | undefined {
  try {
    const r = JSON.parse(storage().getItem(KEY) ?? 'null');
    const ok = r && [r.x, r.y, r.w, r.h].every(v => typeof v === 'number' && Number.isFinite(v)) && r.w > 0 && r.h > 0;
    return ok ? { x: r.x, y: r.y, w: r.w, h: r.h } : undefined;
  } catch { return undefined; }
}

export function saveRect(r: Rect, storage: () => Storage = local) {
  try { storage().setItem(KEY, JSON.stringify(r)); } catch { /* not remembered: the next window opens at the default */ }
}

/** Back to the default (a double click on the title bar). */
export function forgetRect(storage: () => Storage = local) {
  try { storage().removeItem(KEY); } catch { /* nothing to forget */ }
}
