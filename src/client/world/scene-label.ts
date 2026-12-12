// Draws the labels that hang in the 3D scene: a name tag, a status bubble, a task card. A cream or toy-colored pill with a
// cocoa outline and a solid ledge under it, kit icons in place of emoji, and the game font, as in docs/界面设计.md. Pure canvas: world/toon.ts
// turns what this draws into sprites and planes.
import type { IconName } from '../ui/kit/icons';
import { KEY_EM, SCENE, TONES, fillRuns, knownTone, measureRuns, plainText, runsOf, sceneFont, toneFor, type Run, type Tone } from './scene-text';
import { PILL_HEIGHT, SCENE_WEIGHT, TASK_CARD, TEXT_RES } from './scene-type';
import { wrapLines } from './scene-wrap';

export interface TextOpts {
  color?: string;
  /** What it's filled with: a tone's name, or one of the old cartoon colors (see `toneFor`). No fill, no pill: bare words. */
  bg?: string;
  size?: number;
  /** An outline in a status color (an old cartoon color works too). Without one the pill has the usual hairline. */
  border?: string;
  /** An icon before the words, and one after them (a muted microphone after a name). */
  icon?: IconName;
  iconAfter?: IconName;
  /** A key cap before everything else, with this key's name on it (ui/keyname.ts): the key, then what it does. */
  key?: string;
  /** `keep`: the words are somebody's own, so an emoji in them stays an emoji. */
  emoji?: 'icons' | 'keep';
}

export interface CardOpts {
  /** A small pill across the top edge, e.g. a status with its icon. */
  chip?: { text: string; bg: string; color?: string; icon?: IconName };
  /** A second pill beside the first (a worker's pull request next to its status). Without a `chip` it is the only one. */
  extra?: { text: string; bg: string; color?: string; icon?: IconName };
  title: string;
  /** How many lines the title may take (2). One shrinks the text a little before it cuts it with an ellipsis. */
  titleLines?: number;
  body?: string;
  /** How many lines the body may take (3). */
  bodyLines?: number;
  bg: string;
  /** The outline's color, when it isn't the usual hairline (a pull request's state). */
  border?: string;
  /** Widest a line of text may get, in textSprite `size` pixels. */
  maxWidth?: number;
}

/** Labels are drawn at twice the pixels they are shown at, so the hairline and the small text stay sharp from across the room. */
export const LABEL_RES = TEXT_RES;

/** The tone of a label, and the color of its outline. */
function look(bg: string | undefined, border: string | undefined, color: string | undefined): { tone: Tone; edge: string; heavy: boolean } {
  const base = toneFor(bg);
  // A fill the kit has no tone for keeps the color the caller gave its words.
  const tone = bg && !knownTone(bg) && color ? { ...base, ink: color } : base;
  const named = knownTone(border);
  // The old ink or white outline was decoration. A status color's outline says something, so it stays, a little bolder.
  const says = named && named !== 'surface' && named !== 'primary' && named !== 'quiet';
  return says ? { tone, edge: named === 'alert' ? SCENE.danger : TONES[named].ink, heavy: true } : { tone, edge: tone.edge, heavy: false };
}

/** How far the solid ledge under a label drops, in shown pixels. */
const LEDGE = 3;
/** The room above and below a key cap inside its pill, together, over the words' size. */
const KEY_ROOM = 0.3;

function pill(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, R: number, tone: Tone, edge: string, edgeWidth: number) {
  g.beginPath();
  g.roundRect(x, y + LEDGE * R, w, h, r);
  g.fillStyle = edge;
  g.fill();
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  g.fillStyle = tone.fill;
  g.fill();
  g.lineWidth = edgeWidth * R;
  g.strokeStyle = edge;
  g.stroke();
}

/** A sign board: a rounded plate with its darker side and bottom showing under it, a light top and a rim. */
function plate(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, R: number, tone: Tone) {
  const r = Math.min(h * 0.26, 18 * R);
  const depth = SIGN_DEPTH * R;
  g.beginPath();
  g.roundRect(x + depth * 0.5, y + depth, w, h, r);
  g.fillStyle = tone.edge;
  g.fill();
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  g.fillStyle = tone.fill;
  g.fill();
  g.save();
  g.clip();
  g.fillStyle = 'rgba(255, 255, 255, 0.1)';
  g.fillRect(x, y, w, h * 0.42);
  g.restore();
  g.beginPath();
  g.roundRect(x + 5 * R, y + 5 * R, w - 10 * R, h - 10 * R, Math.max(0, r - 5 * R));
  g.lineWidth = 2 * R;
  g.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  g.stroke();
}

/** How thick a sign board looks: how far its side and bottom show (shown pixels). */
const SIGN_DEPTH = 7;

/**
 * A sign board filling `canvas`, as a room's sign is drawn (see plate), with `lines` of white letters down
 * it, each `size` shown pixels high (the canvas has LABEL_RES times that) and `share` of the board's height.
 */
export function paintSign(canvas: HTMLCanvasElement, lines: { text: string; size: number; share: number }[]) {
  const R = LABEL_RES;
  const g = canvas.getContext('2d')!;
  g.clearRect(0, 0, canvas.width, canvas.height);
  const w = canvas.width / R;
  const h = canvas.height / R;
  const inset = 5;
  const tone = TONES.sign;
  plate(g, inset * R, inset * R, (w - 2 * inset - SIGN_DEPTH * 0.5) * R, (h - 2 * inset - SIGN_DEPTH) * R, R, tone);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = tone.ink;
  const face = h - 2 * inset - SIGN_DEPTH;
  let y = inset;
  for (const line of lines) {
    g.font = sceneFont(SCENE_WEIGHT.title, line.size * R);
    fillRuns(g, runsOf(line.text, false), ((w - SIGN_DEPTH * 0.5) * R) / 2, (y + (face * line.share) / 2 + line.size * 0.04) * R);
    y += face * line.share;
  }
}

/** A pill of text drawn to a canvas; `w` and `h` are its size in the pixels it is shown at (the canvas has `LABEL_RES` times that). */
export function drawTextLabel(text: string, opts: TextOpts): { canvas: HTMLCanvasElement; w: number; h: number } {
  const R = LABEL_RES;
  const size = opts.size ?? 48;
  const canvas = document.createElement('canvas');
  const g = canvas.getContext('2d')!;
  const sign = knownTone(opts.bg) === 'sign';
  const font = sceneFont(opts.bg && !sign ? SCENE_WEIGHT.strong : SCENE_WEIGHT.title, size * R);
  g.font = font;
  const runs: Run[] = [...(opts.key ? [{ key: opts.key } as Run] : []), ...(opts.icon ? [{ icon: opts.icon } as Run] : []), ...(text ? runsOf(text, opts.emoji === 'keep') : []), ...(opts.iconAfter ? [{ icon: opts.iconAfter } as Run] : [])];
  const w = Math.ceil(measureRuns(g, runs) / R) + size + (sign ? SIGN_DEPTH + 10 : 0);
  // A key cap is taller than the words: the pill grows round it, with KEY_ROOM to spare and the 5px margin (`inset`) above and below.
  const h = Math.ceil(Math.max(size * PILL_HEIGHT, opts.key ? size * (KEY_EM + KEY_ROOM) + 10 : 0)) + (sign ? SIGN_DEPTH + 4 : 0);
  canvas.width = w * R;
  canvas.height = h * R;
  g.font = font;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const { tone, edge, heavy } = look(opts.bg, opts.border, opts.color);
  if (sign) {
    const inset = 5;
    plate(g, inset * R, inset * R, (w - 2 * inset - SIGN_DEPTH * 0.5) * R, (h - 2 * inset - SIGN_DEPTH) * R, R, tone);
    g.fillStyle = tone.ink;
    fillRuns(g, runs, ((w - SIGN_DEPTH * 0.5) * R) / 2, ((h - SIGN_DEPTH) / 2 + size * 0.04) * R);
    return { canvas, w, h };
  }
  if (opts.bg) {
    const inset = 5;
    pill(g, inset * R, (inset - LEDGE / 2) * R, (w - 2 * inset) * R, (h - 2 * inset) * R, ((h - 2 * inset) / 2) * R, R, tone, edge, heavy ? 3.5 : 2.5);
    g.fillStyle = tone.ink;
  } else g.fillStyle = opts.color ?? SCENE.ink;
  fillRuns(g, runs, (w * R) / 2, (h / 2 - LEDGE / 2 + size * 0.04) * R);
  return { canvas, w, h };
}

export interface CardArt {
  canvas: HTMLCanvasElement;
  w: number;
  h: number;
  /** How far up the canvas the tip of the tail is, 0 to 1: the sprite's anchor. */
  tip: number;
  /** Its smallest and its biggest text (the chip or the body, and the title) over the canvas's height, so the card can be sized on the screen by its text. */
  textShare: { min: number; max: number };
  /** The lines it shows, title first: what a readability check counts and looks for "…" in. */
  lines: string[];
}

/**
 * A speech-bubble card: status pill, bold title (up to 2 lines) and a smaller body (up to 3), with a tail pointing
 * down. The tip of the tail is its anchor, so it sits right on top of what it is about.
 */
export function drawCard(o: CardOpts): CardArt {
  const R = LABEL_RES;
  const T = TASK_CARD;
  const maxW = (o.maxWidth ?? T.maxWidth) * R;
  const pad = T.pad * R;
  const lw = 2.5 * R;
  const tail = 11 * R;
  const shade = 7 * R;
  const chipFont = sceneFont(SCENE_WEIGHT.strong, T.chip * R);
  const chipH = T.chipHeight * R;
  const titleLH = T.titleLine * R;
  const bodyFont = sceneFont(SCENE_WEIGHT.body, T.body * R);
  const bodyLH = T.bodyLine * R;

  const g = document.createElement('canvas').getContext('2d')!;
  // A one-line title is shrunk to fit (down to T.titleMin) before it is cut; a longer one wraps at T.title.
  const oneLine = o.titleLines === 1 ? fitLine((px) => (t) => ((g.font = sceneFont(SCENE_WEIGHT.strong, px)), g.measureText(t).width), plainText(o.title), maxW, T.title * R, T.titleMin * R) : undefined;
  const titleFont = sceneFont(SCENE_WEIGHT.strong, oneLine?.size ?? T.title * R);
  g.font = titleFont;
  const title = oneLine ? [oneLine.text] : wrap(g, plainText(o.title), maxW, o.titleLines ?? 2);
  const titleW = Math.max(...title.map((l) => g.measureText(l).width));
  g.font = bodyFont;
  const body = o.body ? wrap(g, plainText(o.body), maxW, o.bodyLines ?? 3) : [];
  const bodyW = body.length ? Math.max(...body.map((l) => g.measureText(l).width)) : 0;
  g.font = chipFont;
  const pills = [o.chip, o.extra].filter((c): c is NonNullable<CardOpts['chip']> => !!c).map((c) => {
    const runs: Run[] = [...(c.icon ? [{ icon: c.icon } as Run] : []), ...runsOf(c.text)];
    return { c, runs, w: measureRuns(g, runs) + 20 * R };
  });
  const pillGap = 8 * R;
  const chipW = pills.reduce((sum, p) => sum + p.w, 0) + pillGap * Math.max(0, pills.length - 1);

  const bw = Math.ceil(Math.max(titleW, bodyW, chipW + 2 * pad) + 2 * pad);
  const w = bw + 2 * shade;
  const top = shade + (pills.length ? chipH / 2 : lw);
  const titleY = top + (pills.length ? chipH / 2 + 6 * R : pad);
  const bodyY = titleY + title.length * titleLH + 4 * R;
  const bottom = bodyY + body.length * bodyLH + pad * 0.7;
  const h = Math.ceil(bottom + tail + lw + 2 * R + LEDGE * R);

  const canvas = g.canvas;
  canvas.width = w;
  canvas.height = h;
  const { tone, edge, heavy } = look(o.bg, o.border, undefined);
  // One outline for the card and its tail, so the border runs unbroken down the tail.
  const x0 = shade + lw / 2;
  const x1 = w - shade - lw / 2;
  const cx = w / 2;
  const r = 14 * R;
  g.beginPath();
  g.moveTo(x0 + r, top);
  g.arcTo(x1, top, x1, bottom, r);
  g.arcTo(x1, bottom, x0, bottom, r);
  g.lineTo(cx + tail, bottom);
  g.lineTo(cx, bottom + tail);
  g.lineTo(cx - tail, bottom);
  g.arcTo(x0, bottom, x0, top, r);
  g.arcTo(x0, top, x1, top, r);
  g.closePath();
  // The solid ledge first, the same shape dropped a little, then the card over it.
  g.save();
  g.translate(0, LEDGE * R);
  g.fillStyle = edge;
  g.fill();
  g.restore();
  g.fillStyle = tone.fill;
  g.fill();
  g.lineWidth = heavy ? 3.5 * R : lw;
  g.lineJoin = 'round';
  g.strokeStyle = edge;
  g.stroke();

  g.textAlign = 'center';
  g.textBaseline = 'middle';
  let left = cx - chipW / 2;
  for (const p of pills) {
    const chipFill = look(p.c.bg, undefined, p.c.color).tone;
    g.beginPath();
    g.roundRect(left, top - chipH / 2, p.w, chipH, chipH / 2);
    g.fillStyle = chipFill.fill;
    g.fill();
    g.lineWidth = 2 * R;
    g.strokeStyle = chipFill.edge;
    g.stroke();
    g.font = chipFont;
    g.fillStyle = chipFill.ink;
    fillRuns(g, p.runs, left + p.w / 2, top + R);
    left += p.w + pillGap;
  }
  g.font = titleFont;
  g.fillStyle = SCENE.ink;
  title.forEach((l, i) => g.fillText(l, cx, titleY + (i + 0.5) * titleLH));
  g.font = bodyFont;
  g.fillStyle = SCENE.muted;
  body.forEach((l, i) => g.fillText(l, cx, bodyY + (i + 0.5) * bodyLH));
  const titlePx = oneLine?.size ?? T.title * R;
  const smallest = Math.min(titlePx, ...(pills.length ? [T.chip * R] : []), ...(body.length ? [T.body * R] : []));
  return { canvas, w, h, tip: (h - (bottom + tail)) / h, textShare: { min: smallest / h, max: titlePx / h }, lines: [...title, ...body] };
}

/** One line of text at the biggest size from `size` down to `minSize` (px) at which it fits in `maxW`, or ending in "…" at `minSize` when none does. `widthAt(px)` measures a string at that size. */
export function fitLine(widthAt: (px: number) => (text: string) => number, text: string, maxW: number, size: number, minSize: number): { text: string; size: number } {
  for (let px = size; px > minSize; px--) if (widthAt(px)(text) <= maxW) return { text, size: px };
  const fits = widthAt(minSize);
  if (fits(text) <= maxW) return { text, size: minSize };
  const chars = [...text];
  while (chars.length > 1 && fits(`${chars.join('').trimEnd()}…`) > maxW) chars.pop();
  return { text: `${chars.join('').trimEnd()}…`, size: minSize };
}

/** At most `maxLines` lines, Chinese broken by the character, ending in "…" when the text doesn't fit (see scene-wrap.ts). */
function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number, maxLines: number): string[] {
  return wrapLines((t) => ctx.measureText(t).width, text, maxW, maxLines).lines;
}
