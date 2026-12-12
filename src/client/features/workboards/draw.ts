import { tr } from '../../i18n';
// How a work board looks: up to six cards in two rows of three on a cork board (pending decisions, shipped)
// or a whiteboard (in progress), drawn onto a canvas that hangs on the board's face. A card that has just
// come up is pressed on with a little bounce, and one whose place changed slides over to its new one.
import * as THREE from 'three';
import { WORK_BOARD_LIMIT, type WorkBoardKind, type WorkCard } from '../../../shared/workboards';
import { timeAgo } from '../../ui/dom';
import { SCENE_FONT } from '../../world/scene-type';
import { breakPieces, wrapLines } from '../../world/scene-wrap';

/** The canvas: the board's 2:1, sharp enough to read across the room. */
export const BOARD_W = 2048;
export const BOARD_H = 1024;
const COLS = 3;
const PAD_X = 70;
const PAD_TOP = 70;
const PAD_BOTTOM = 86;
const GAP_X = 58;
const GAP_Y = 58;
export const CARD_W = (BOARD_W - PAD_X * 2 - GAP_X * (COLS - 1)) / COLS;
export const CARD_H = (BOARD_H - PAD_TOP - PAD_BOTTOM - GAP_Y) / 2;
/** The text on a card: its title as big as fits, in at most two lines, never under the smaller size. */
const TITLE_PX = 92;
const TITLE_LINES = 2;
/** The smallest a title gets, still read from across the room: one that doesn't fit in two lines at it ends in "…". */
const TITLE_FLOOR = 56;
const SMALL_PX = 56;
const INK = '#2b2d42';

/** How long a card takes to be pressed on, and to slide to a new place. */
const PRESS_MS = 520;
const SLIDE_MS = 420;

/** The middle of card slot `i` on the canvas. */
export function slotCenter(i: number): { x: number; y: number } {
  const c = i % COLS;
  const r = Math.floor(i / COLS);
  return { x: PAD_X + c * (CARD_W + GAP_X) + CARD_W / 2, y: PAD_TOP + r * (CARD_H + GAP_Y) + CARD_H / 2 };
}

/** A card's tilt: the same every time for the same card, a few degrees either way. */
function tiltOf(key: string): number {
  let h = 0;
  for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return ((Math.abs(h) % 7) - 3) * 0.011;
}

const NOTE = { decisions: ['#fff3a3', '#ffd6e0', '#ffe5b4'], shipped: ['#c9f2d4', '#d4f0ff', '#e6f7c1'] } as const;
const PINS = ['#ef476f', '#118ab2', '#06d6a0', '#ffd166'];

function easeOutBack(t: number): number {
  const c = 1.6;
  return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2);
}
const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

/** Draws one card, its middle at the origin of `g`: what it says, in the look of its board. */
export function drawCard(g: CanvasRenderingContext2D, kind: WorkBoardKind, card: WorkCard, w = CARD_W, h = CARD_H) {
  const x0 = -w / 2;
  const y0 = -h / 2;
  const hash = Math.abs([...card.key].reduce((a, ch) => (a * 33 + ch.charCodeAt(0)) | 0, 7));
  if (kind === 'doing') {
    // A white card held up by a magnet, a stripe of its employee's color down the side.
    g.fillStyle = '#ffffff';
    roundRect(g, x0, y0, w, h, 18);
    g.fill();
    g.lineWidth = 3;
    g.strokeStyle = '#cfd6de';
    g.stroke();
    g.fillStyle = card.who?.color ?? '#8d99ae';
    roundRect(g, x0, y0, 22, h, 18);
    g.fill();
    g.fillRect(x0 + 11, y0, 11, h);
  } else {
    const colors = NOTE[kind];
    g.fillStyle = colors[hash % colors.length];
    g.fillRect(x0, y0, w, h);
    // The note's bottom edge curls a little off the cork.
    const curl = g.createLinearGradient(0, y0 + h - 40, 0, y0 + h);
    curl.addColorStop(0, 'rgba(0,0,0,0)');
    curl.addColorStop(1, 'rgba(0,0,0,.07)');
    g.fillStyle = curl;
    g.fillRect(x0, y0 + h - 40, w, 40);
  }
  const left = x0 + (kind === 'doing' ? 52 : 36);
  const textW = w - (left - x0) - 34;
  const footer = kind === 'decisions' ? 0 : SMALL_PX * 2.1;
  const top = y0 + 44;
  const room = h - 44 - 30 - footer;
  // The biggest size the whole title fits at, in at most two lines (as many as the card has room for at that size),
  // broken between words and Chinese characters, never inside a word. One that doesn't fit even at the smallest
  // size is cut short with "…" at the end of its second line.
  const measureAt = (px: number) => ((g.font = `600 ${px}px ${SCENE_FONT}`), (t: string) => g.measureText(t).width);
  const pieces = breakPieces(card.title.trim());
  let size = TITLE_PX;
  let lines: string[] = [];
  for (let px = TITLE_PX; px >= TITLE_FLOOR; px -= 2) {
    const measure = measureAt(px);
    const got = wrapLines(measure, card.title, textW, Math.min(TITLE_LINES, Math.max(1, Math.floor(room / (px * 1.22)))));
    size = px;
    lines = got.lines;
    // Fits with every word whole, and doesn't leave one character alone on its last line (a size smaller usually takes it up).
    const whole = pieces.every((p) => measure(p) <= textW);
    if (!got.cut && whole && !(got.lines.length > 1 && [...got.lines[got.lines.length - 1]].length < 2 && px > TITLE_PX * 0.8)) break;
  }
  g.font = `600 ${size}px ${SCENE_FONT}`;
  g.fillStyle = INK;
  g.textBaseline = 'top';
  g.textAlign = 'left';
  lines.forEach((line, i) => g.fillText(line, left, top + i * size * 1.22));
  const fy = y0 + h - 34 - SMALL_PX * 1.3;
  if (kind === 'doing' && card.who) {
    // The employee on it: a round badge in his color with the first letter of his name, and the name.
    const r = SMALL_PX * 0.86;
    g.beginPath();
    g.arc(left + r, fy + SMALL_PX / 2, r, 0, Math.PI * 2);
    g.fillStyle = card.who.color;
    g.fill();
    g.lineWidth = 4;
    g.strokeStyle = INK;
    g.stroke();
    g.fillStyle = '#ffffff';
    g.font = `700 ${Math.round(r * 1.15)}px ${SCENE_FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText([...card.who.name][0]?.toUpperCase() ?? '', left + r, fy + SMALL_PX / 2 + 2);
    g.textAlign = 'left';
    // The whole name, smaller if it has to be.
    let px = SMALL_PX + 4;
    for (; px > 20; px -= 2) if (measureAt(px)(card.who.name) <= textW - r * 2 - 18) break;
    g.font = `600 ${px}px ${SCENE_FONT}`;
    g.fillStyle = '#4a4d61';
    g.fillText(card.who.name, left + r * 2 + 18, fy + SMALL_PX / 2 + 2);
  } else if (kind === 'shipped') {
    // A tick, and how long ago it went live.
    g.strokeStyle = '#1e8f4e';
    g.lineWidth = 7;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(left, fy + SMALL_PX * 0.5);
    g.lineTo(left + SMALL_PX * 0.35, fy + SMALL_PX * 0.85);
    g.lineTo(left + SMALL_PX * 0.95, fy + SMALL_PX * 0.12);
    g.stroke();
    g.font = `600 ${SMALL_PX}px ${SCENE_FONT}`;
    g.fillStyle = '#3d6b4f';
    g.textBaseline = 'middle';
    g.fillText(timeAgo(card.at), left + SMALL_PX * 1.3, fy + SMALL_PX / 2 + 2);
  }
  g.textBaseline = 'alphabetic';
  // What holds it up: a pin in a note, a magnet on the whiteboard.
  g.beginPath();
  g.arc(0, y0 + 14, kind === 'doing' ? 17 : 15, 0, Math.PI * 2);
  g.fillStyle = kind === 'doing' ? '#2b2d42' : PINS[hash % PINS.length];
  g.fill();
  g.lineWidth = 4;
  g.strokeStyle = kind === 'doing' ? '#55596e' : INK;
  g.stroke();
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
}

/** The board itself without cards: cork, or a whiteboard with its marker tray. Drawn once. */
function backdrop(kind: WorkBoardKind): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = BOARD_W;
  c.height = BOARD_H;
  const g = c.getContext('2d')!;
  if (kind === 'doing') {
    g.fillStyle = '#f7f9fb';
    g.fillRect(0, 0, BOARD_W, BOARD_H);
    const sheen = g.createLinearGradient(0, 0, BOARD_W, BOARD_H);
    sheen.addColorStop(0, 'rgba(255,255,255,.6)');
    sheen.addColorStop(1, 'rgba(200,210,220,.25)');
    g.fillStyle = sheen;
    g.fillRect(0, 0, BOARD_W, BOARD_H);
    g.fillStyle = '#c9d1d9';
    g.fillRect(0, BOARD_H - 38, BOARD_W, 38);
    ['#e63946', '#1f5fbf', '#1e8f4e', '#2b2d42'].forEach((col, i) => {
      g.fillStyle = col;
      g.fillRect(BOARD_W - 520 + i * 110, BOARD_H - 52, 84, 22);
    });
    return c;
  }
  g.fillStyle = '#d8a86a';
  g.fillRect(0, 0, BOARD_W, BOARD_H);
  let seed = kind === 'shipped' ? 11 : 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 4200; i++) {
    g.fillStyle = rnd() > 0.5 ? 'rgba(120,70,30,.18)' : 'rgba(255,240,210,.18)';
    g.fillRect(rnd() * BOARD_W, rnd() * BOARD_H, 5, 5);
  }
  return c;
}

interface Placed {
  card: WorkCard;
  /** Where it is drawn now, and where it is going. */
  from: { x: number; y: number };
  to: { x: number; y: number };
  moved: number;
  /** When it was pressed on; 0 for a card that was there already. */
  pressed: number;
}

/** One board's canvas texture, with its cards and what they are doing. */
export class WorkBoardTexture {
  readonly texture: THREE.CanvasTexture;
  private canvas = document.createElement('canvas');
  private g: CanvasRenderingContext2D;
  private back: HTMLCanvasElement;
  private placed = new Map<string, Placed>();
  private order: string[] = [];
  /** Cards held off the board, their place kept empty: one flying over to it. */
  private held = new Set<string>();

  constructor(readonly kind: WorkBoardKind) {
    this.canvas.width = BOARD_W;
    this.canvas.height = BOARD_H;
    this.g = this.canvas.getContext('2d')!;
    this.back = backdrop(kind);
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;
  }

  /** Where a card is on the canvas now, if it is on the board. */
  where(key: string): { x: number; y: number } | undefined {
    const p = this.placed.get(key);
    return p ? { ...p.to } : undefined;
  }

  card(key: string): WorkCard | undefined {
    return this.placed.get(key)?.card;
  }

  /** Puts up `cards`: new ones are pressed on (unless `quiet`), ones that moved slide. */
  set(cards: readonly WorkCard[], now: number, quiet: boolean) {
    const next = new Map<string, Placed>();
    cards.slice(0, WORK_BOARD_LIMIT).forEach((card, i) => {
      const to = slotCenter(i);
      const was = this.placed.get(card.key);
      if (was) {
        const here = this.at(was, now);
        const moved = here.x !== to.x || here.y !== to.y;
        next.set(card.key, { card, from: moved ? here : was.from, to, moved: moved ? now : was.moved, pressed: was.pressed });
      } else next.set(card.key, { card, from: to, to, moved: 0, pressed: quiet ? 0 : now });
    });
    this.placed = next;
    this.order = cards.slice(0, WORK_BOARD_LIMIT).map((c) => c.key);
    this.draw(now);
  }

  /** Keeps a card's place empty (it's on its way) or, `false`, puts it in with a thump. */
  hold(key: string, on: boolean, now: number) {
    if (on) this.held.add(key);
    else if (this.held.delete(key)) {
      const p = this.placed.get(key);
      if (p) p.pressed = now - PRESS_MS * 0.55;
    }
    this.draw(now);
  }

  private at(p: Placed, now: number): { x: number; y: number } {
    if (!p.moved) return p.to;
    const t = Math.min(1, (now - p.moved) / SLIDE_MS);
    const e = easeInOut(t);
    return { x: p.from.x + (p.to.x - p.from.x) * e, y: p.from.y + (p.to.y - p.from.y) * e };
  }

  /** Whether anything on it is still moving. */
  busy(now: number): boolean {
    for (const p of this.placed.values()) if ((p.pressed && now - p.pressed < PRESS_MS) || (p.moved && now - p.moved < SLIDE_MS)) return true;
    return false;
  }

  draw(now: number) {
    const g = this.g;
    g.drawImage(this.back, 0, 0);
    if (!this.order.length && this.kind === 'decisions') {
      g.fillStyle = 'rgba(43,45,66,.78)';
      g.font = `600 92px ${SCENE_FONT}`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(tr('No decisions pending'), BOARD_W / 2, BOARD_H / 2);
      g.textAlign = 'left';
      g.textBaseline = 'alphabetic';
    }
    for (const key of this.order) {
      if (this.held.has(key)) continue;
      const p = this.placed.get(key)!;
      const pos = this.at(p, now);
      const t = p.pressed ? Math.min(1, (now - p.pressed) / PRESS_MS) : 1;
      // Pressed on: it comes in a little big and off the board, and settles with a bounce.
      const scale = t >= 1 ? 1 : 1.28 - 0.28 * easeOutBack(t);
      const lift = (1 - Math.min(1, t * 1.4)) * 26;
      g.save();
      g.globalAlpha = Math.min(1, t * 3);
      g.translate(pos.x, pos.y);
      g.rotate(tiltOf(key));
      g.scale(scale, scale);
      g.fillStyle = 'rgba(0,0,0,.22)';
      g.fillRect(-CARD_W / 2 + 8 + lift, -CARD_H / 2 + 12 + lift * 1.3, CARD_W, CARD_H);
      drawCard(g, this.kind, p.card);
      g.restore();
    }
    this.texture.needsUpdate = true;
  }
}
