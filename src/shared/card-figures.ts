// The figure standing in each level-up card's window (client/cards/blocks.ts), built of boxes of pixels, and the
// prop each card's figure holds. It is read from a file of the boss's own next to the cards' file
// (server/level-cards.ts), never part of this repository; without that file the cards show the office's own
// figure instead.

/** Where the page reads the figure from, next to the cards (shared/level-cards.ts). */
export const CARD_FIGURES = '/cards/figures';

/** What a figure can hold, each drawn here (client/cards/blocks.ts). */
export const CARD_PROPS = ['clipboard', 'folder', 'flashlight'] as const;
export type CardProp = (typeof CARD_PROPS)[number];

export type Vec3 = [number, number, number];

/** A box of the figure, in pixels: its corner at the top left at the back (x right, y down, z toward you), and
 * how wide, tall and deep it is. */
export interface FigureBox {
  at: Vec3;
  size: Vec3;
  color: string;
}

/** A patch painted on the front of a box, such as an eye: from the box's top left on its front, in pixels. */
export interface FigureMark {
  box: number;
  at: [number, number];
  size: [number, number];
  color: string;
}

export interface CardFigure {
  boxes: FigureBox[];
  marks: FigureMark[];
  /** Where it holds its prop, in pixels. */
  hand: Vec3;
}

export interface CardFigures {
  figure: CardFigure | null;
  /** The prop each card holds, by the card's id; a card left out holds what its role does. */
  props: Record<string, CardProp>;
}

export const NO_CARD_FIGURES: CardFigures = { figure: null, props: {} };

const MAX_BOXES = 48;
const MAX_MARKS = 32;
const MAX_PROPS = 64;
/** How far from its first corner a figure may reach, in pixels, and the finest step it is drawn in. */
const SPAN = 64;
const STEP = 4;

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const num = (v: unknown, min: number, max: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.min(max, Math.max(min, v)) * STEP) / STEP : null;
const color = (v: unknown) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : null);

function nums(v: unknown, n: number, min: number, max: number): number[] | null {
  if (!Array.isArray(v) || v.length !== n) return null;
  const out = v.map((x) => num(x, min, max));
  return out.every((x) => x !== null) ? (out as number[]) : null;
}
const vec3 = (v: unknown, min: number, max: number) => nums(v, 3, min, max) as Vec3 | null;
const vec2 = (v: unknown, min: number, max: number) => nums(v, 2, min, max) as [number, number] | null;

function box(raw: unknown): FigureBox | null {
  const b = obj(raw);
  const at = vec3(b.at, -SPAN, SPAN);
  const size = vec3(b.size, 0, SPAN);
  const c = color(b.color);
  return at && size && size.every((s) => s > 0) && c ? { at, size, color: c } : null;
}

function mark(raw: unknown, boxes: number): FigureMark | null {
  const m = obj(raw);
  const at = vec2(m.at, 0, SPAN);
  const size = vec2(m.size, 0, SPAN);
  const c = color(m.color);
  const i = typeof m.box === 'number' && Number.isInteger(m.box) && m.box >= 0 && m.box < boxes ? m.box : -1;
  return at && size && size.every((s) => s > 0) && c && i >= 0 ? { box: i, at, size, color: c } : null;
}

/** The figure file as the page can trust it: no figure when it has no box, unknown props dropped. */
export function parseCardFigures(raw: unknown): CardFigures {
  const r = obj(raw);
  const f = obj(r.figure);
  const boxes = (Array.isArray(f.boxes) ? f.boxes.slice(0, MAX_BOXES) : []).map(box).filter((b): b is FigureBox => !!b);
  const marks = (Array.isArray(f.marks) ? f.marks.slice(0, MAX_MARKS) : []).map((m) => mark(m, boxes.length)).filter((m): m is FigureMark => !!m);
  const hand = vec3(f.hand, -SPAN, SPAN) ?? [0, 0, 0];
  const props: Record<string, CardProp> = {};
  for (const [id, p] of Object.entries(obj(r.props)).slice(0, MAX_PROPS)) {
    const prop = CARD_PROPS.find((name) => name === p);
    if (prop && id.length <= 64) props[id] = prop;
  }
  return { figure: boxes.length ? { boxes, marks, hand } : null, props };
}
