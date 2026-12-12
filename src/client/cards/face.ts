// A card's face, painted on a canvas for the 3D card (stage.ts) to wear: everything placed where the reference
// card has it, measured off the photo in a 1000 × 1400 card (docs/升级卡片.md), and painted at twice that so the
// pixel letters stay sharp when the card tilts. Beside it a small map of where the face is foil, glitters and
// shines, which the card's shader (holo.ts) reads. Everything the file says goes on as text, never as markup. The
// words the card draws itself are in the page's language (words.ts). The letters, LEVEL UP among them, are cut
// into the card as deep as its tier says (looks.ts), and the relief of the cuts is drawn for the shader too.
import { LEVEL_CARD_STATS, levelExp, type LevelCard } from '../../shared/level-cards';
import { drawAvatar, SPRITE_SIZE } from './avatars';
import { DEPARTURE_MONO } from './fonts/departure-mono';
import { JERSEY_10 } from './fonts/jersey-10';
import { carvingOf, topTier, type Look } from './looks';
import { blankRelief, carveOff, carveOn, carveSquares, drawSquares, drawText, measure, type ColumnColor, type Type } from './pixel-type';
import { fillTitle, titleSquares } from './title';
import { cardText, cardWords } from './words';

/** The card in layout units, and how many canvas pixels each unit is. */
export const CARD_W = 1000;
export const CARD_H = 1400;
const SCALE = 2;
/** The map of foil (red), glitter (green) and shine (blue), in canvas pixels per layout unit. */
const MAP_SCALE = 0.5;

/** The frame round the panel, and the corners' radii. */
export const RIM = 20;
export const OUTER_RADIUS = 34;
const INNER_RADIUS = 16;

/** Our own name on the notice line, where the reference card has its own. */
const NET = 'HERDR//NET';
/** Segments in each stat's bar. */
const SEGMENTS = 20;

/** The card's letters, all pixel fonts drawn square by square (pixel-type.ts), each square a whole number of layout
 * units: Jersey 10 for what is read first, its strokes two squares thick like LEVEL UP's, and Departure Mono for
 * the rest, the reference card's own small letters. Biggest first: the name and the levels, the numbers, the
 * labels and words. */
const NAME: Type = { font: JERSEY_10, p: 5 };
const LEVEL: Type = { font: JERSEY_10, p: 5, figures: true };
const FIGURE: Type = { font: JERSEY_10, p: 3, figures: true };
const MARK: Type = { font: JERSEY_10, p: 3 };
const TEXT: Type = { font: DEPARTURE_MONO, p: 3 };
/** The arrow between the levels, which only Departure Mono has, on the levels' squares. */
const ARROW: Type = { font: DEPARTURE_MONO, p: 5 };

/** The name at the biggest size it fits in `room` at, a square smaller at a time. */
function nameType(text: string, room: number): Type {
  for (let p = NAME.p; p > 2; p--) if (measure(text, { ...NAME, p }).width <= room) return { ...NAME, p };
  return { ...NAME, p: 2 };
}

type Ctx = CanvasRenderingContext2D;
const num = (n: number) => n.toLocaleString('en-US');
const pad3 = (n: number) => String(n).padStart(3, '0');

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

/** Words on one line, a space apart as the font sets them, the first one's ink starting at `x`. */
function words(ctx: Ctx, line: [string, Type, string][], x: number, baseline: number) {
  let pen = x - measure(line[0][0], line[0][1]).left;
  for (const [text, type, color] of line) {
    drawText(ctx, text, pen + measure(text, type).left, baseline, type, color);
    pen += measure(`${text} `, type).advance;
  }
}

/** A round dot as squares: on the notice line, and before a tier below HOLO. */
const DOT = ['.##.', '####', '####', '.##.'];

/** The top tier's name in a rainbow: a color to each column of its squares, red where it starts round to violet. */
const rainbow: ColumnColor = (column, columns) => `hsl(${Math.round((column / Math.max(1, columns - 1)) * 285)} 92% 70%)`;

/** A pseudo-random sequence from a string, for the avatar's stars: the same card always has the same sky. */
function seeded(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
}

/** The frame and the panel inside it, with its glows: the same on both faces. */
export function paintGround(ctx: Ctx, look: Look) {
  ctx.fillStyle = look.rim;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  if (look.foil) {
    // Silver, a little brighter at the top where the light falls: the shader puts the rainbow in.
    const sheen = ctx.createLinearGradient(0, 0, CARD_W, CARD_H);
    sheen.addColorStop(0, '#f1edf8');
    sheen.addColorStop(0.5, look.rim);
    sheen.addColorStop(1, '#cfc6e2');
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, CARD_W, CARD_H);
  }
  roundRect(ctx, RIM - 1.5, RIM - 1.5, CARD_W - 2 * RIM + 3, CARD_H - 2 * RIM + 3, INNER_RADIUS + 1.5);
  ctx.fillStyle = look.rimLine;
  ctx.fill();
  roundRect(ctx, RIM, RIM, CARD_W - 2 * RIM, CARD_H - 2 * RIM, INNER_RADIUS);
  ctx.save();
  ctx.clip();
  ctx.fillStyle = look.ground;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  const glow = (x: number, y: number, r: number, color: string, alpha: number) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color);
    g.addColorStop(1, 'transparent');
    ctx.globalAlpha = alpha;
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, CARD_W, CARD_H);
    ctx.globalAlpha = 1;
  };
  glow(900, 120, 720, look.glowA, 0.55);
  glow(80, 1350, 640, look.glowB, 0.5);
  glow(520, 1500, 520, look.glowB, 0.35);
  ctx.restore();
}

/** The four corner marks of the notice frame. */
export function corners(ctx: Ctx, color: string) {
  const arm = 55;
  const t = 3.5;
  ctx.fillStyle = color;
  for (const [x, y, sx, sy] of [[41, 42, 1, 1], [959, 42, -1, 1], [41, 1358, 1, -1], [959, 1358, -1, -1]] as const) {
    ctx.fillRect(sx > 0 ? x : x - arm, sy > 0 ? y : y - t, arm, t);
    ctx.fillRect(sx > 0 ? x : x - t, sy > 0 ? y : y - arm + 2, t, arm - 2);
  }
}

/** The level tab's width, in layout units. */
const TAB_W = 130;
/** The avatar's window, in layout units: left, top, right, bottom. */
export const WINDOW = [72, 420, 485, 830] as const;
/** How many window widths the sky behind a see-through window spans: enough to fill it seen at a slant. */
export const SKY_SPAN = 3;

/** The window's sky: light behind the avatar, the look's deep color round it, stars toward the edges. */
function sky(ctx: Ctx, c: LevelCard, look: Look, x0: number, y0: number, size: number, span: number) {
  const cx = x0 + size / 2;
  const cy = y0 + size / 2 + (size / span) * 0.02;
  const r = (size / span) * 0.72;
  const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
  glow.addColorStop(0, '#f2ecff');
  glow.addColorStop(0.18, look.aura);
  glow.addColorStop(0.62, look.deep);
  glow.addColorStop(1, look.deep);
  ctx.fillStyle = glow;
  ctx.fillRect(x0, y0, size, size);
  // Stars: small specks, more of them toward the edges where the sky is dark.
  const rand = seeded(c.id);
  const unit = size / span / 413;
  ctx.fillStyle = look.star;
  for (let i = 0; i < 90 * span * span; i++) {
    const sx = x0 + 6 * unit + rand() * (size - 12 * unit);
    const sy = y0 + 6 * unit + rand() * (size - 12 * unit);
    const edge = Math.min(1, Math.hypot(sx - cx, sy - cy) / (size / span / 2));
    if (rand() > edge * 1.15) continue;
    const s = (rand() < 0.18 ? 4 : 2.4) * unit;
    ctx.globalAlpha = 0.35 + rand() * 0.6;
    ctx.fillRect(sx, sy, s, s);
  }
  ctx.globalAlpha = 1;
}

/** The sky that shows through a see-through window (paintFace with `hole`), SKY_SPAN windows wide. */
export function paintSky(c: LevelCard, look: Look): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1536;
  sky(canvas.getContext('2d')!, c, look, 0, 0, canvas.width, SKY_SPAN);
  return canvas;
}

/** The avatar in its window; with `hole` the window is left see-through, for what is inside the card. */
function avatar(ctx: Ctx, c: LevelCard, look: Look, options: FaceOptions) {
  const [x0, y0, x1, y1] = WINDOW;
  const w = x1 - x0;
  const h = y1 - y0;
  if (options.hole) ctx.clearRect(x0, y0, w, h);
  else window_(ctx, c, look, x0, y0, w, h, options.portrait);
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = look.frame;
  ctx.strokeRect(x0 + 1.25, y0 + 1.25, w - 2.5, h - 2.5);
  // The level tab in the bottom left corner, wide enough for two digits.
  const label = `LV ${c.level}`;
  const labelW = measure(label, TEXT).width;
  ctx.fillStyle = look.tab;
  ctx.fillRect(x0, 790, TAB_W, 40);
  drawText(ctx, label, x0 + (TAB_W - labelW) / 2, 822, TEXT, look.tabInk);
}

/** The window painted flat: its sky and the portrait or the avatar's sprite on it. */
function window_(ctx: Ctx, c: LevelCard, look: Look, x0: number, y0: number, w: number, h: number, portrait?: HTMLImageElement) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x0, y0, w, h);
  ctx.clip();
  sky(ctx, c, look, x0, y0, w, 1);
  if (portrait) {
    // Its pixels square and unsmoothed, as many of them across the window as the card says, its top at the window's top.
    const unit = w / c.portraitWidth;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(portrait, x0 + w / 2 - (portrait.width * unit) / 2, y0, portrait.width * unit, portrait.height * unit);
  } else {
    const cell = (h - 5) / SPRITE_SIZE;
    drawAvatar(ctx, c.avatar, x0 + w / 2 - (cell * SPRITE_SIZE) / 2, y0 + 2.5, cell);
  }
  ctx.restore();
}

function stats(ctx: Ctx, c: LevelCard, look: Look) {
  const said = cardWords();
  const [bx0, bx1] = [274, 815];
  const gap = 4;
  const seg = (bx1 - bx0 - gap * (SEGMENTS - 1)) / SEGMENTS;
  LEVEL_CARD_STATS.forEach((key, i) => {
    const s = c.stats[key];
    // On whole canvas pixels, so no row's letters or bar fall between two.
    const base = Math.round(907 + i * 59.25);
    const top = base - 26;
    const tall = 26.5;
    drawText(ctx, said.stats[key], 76.5, base, TEXT, look.stat);
    if (s.bar === null) {
      const hatch = 294.5 + drawText(ctx, said.noData, 294.5, base - 1, TEXT, look.none) + 18;
      ctx.save();
      ctx.beginPath();
      ctx.rect(hatch, top + 1, bx1 + 5 - hatch, tall - 2);
      ctx.clip();
      ctx.strokeStyle = look.hatch;
      ctx.lineWidth = 3.4;
      for (let x = hatch - tall; x < bx1 + tall; x += 9) {
        ctx.beginPath();
        ctx.moveTo(x, top + tall);
        ctx.lineTo(x + tall, top);
        ctx.stroke();
      }
      ctx.restore();
      // Two long dashes close together, longer than the pixel font's hyphens, as the reference card has them.
      ctx.fillStyle = look.dash;
      ctx.fillRect(881, base - 20, 19, 6);
      ctx.fillRect(904, base - 20, 19, 6);
      return;
    }
    // The bar fills continuously and the segments cut it up, so the last lit one can be lit in part.
    const lit = s.bar * SEGMENTS;
    for (let j = 0; j < SEGMENTS; j++) {
      const x = bx0 + j * (seg + gap);
      const part = Math.min(1, Math.max(0, lit - j));
      ctx.fillStyle = look.unlit;
      ctx.fillRect(x, top, seg, tall);
      if (part <= 0) continue;
      ctx.fillStyle = look.lit;
      ctx.fillRect(x, top, seg * part, tall);
    }
    drawText(ctx, s.text, 926.5, base + 2, FIGURE, look.figure, { right: true, shadow: look.titleShade });
  });
}

function experience(ctx: Ctx, c: LevelCard, look: Look) {
  const said = cardWords();
  const base = 1211.5;
  let x = 76.5;
  x += drawText(ctx, 'EXP', x, base, MARK, look.exp) + 22;
  x += drawText(ctx, num(c.exp.current), x, base, TEXT, look.expNow) + 18;
  drawText(ctx, `/ ${num(c.exp.next)}`, x, base, TEXT, look.expOf);
  // Nothing more to go is the last level: MAX LEVEL and the bar full.
  const max = c.toNext === 0;
  drawText(ctx, max ? said.maxLevel : said.toLevel(num(c.toNext), c.level + 1), 926.5, base, TEXT, max ? look.footBold : look.foot, { right: true });
  // The bar is how far into this level it is: from what reaching it took (50 × level², shared/level-cards.ts)
  // to what the next one takes.
  const from = levelExp(c.level);
  const fill = max ? 1 : c.exp.next > from ? Math.min(1, Math.max(0, (c.exp.current - from) / (c.exp.next - from))) : 0;
  const [x0, y0, x1, y1] = [73, 1230, 928, 1262];
  ctx.fillStyle = look.expEmpty;
  ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
  ctx.lineWidth = 2.2;
  ctx.strokeStyle = look.expEdge;
  ctx.strokeRect(x0 + 1.1, y0 + 1.1, x1 - x0 - 2.2, y1 - y0 - 2.2);
  const [ix0, ix1] = [x0 + 5, x1 - 5];
  const end = ix0 + (ix1 - ix0) * fill;
  ctx.fillStyle = look.expFill;
  for (let sx = ix0; sx < end; sx += 10.5) ctx.fillRect(sx, y0 + 6, Math.min(7.5, end - sx), y1 - y0 - 12);
}

function foot(ctx: Ctx, c: LevelCard, look: Look) {
  const said = cardWords();
  const base = 1331.5;
  if (c.nextTier) words(ctx, [[said.nextTier, TEXT, look.foot], [cardText(c, 'nextTier'), TEXT, look.footBold], [said.atLevel(c.nextTier.atLevel), TEXT, look.foot]], 74.5, base);
  if (c.nightShift) drawText(ctx, said.nightShift, 922, base, TEXT, look.foot, { right: true });
}

/** The notice line's left part: our dot, our name and the word, or the card's own icon and words. */
function notice(ctx: Ctx, c: LevelCard, look: Look) {
  const base = 89.5;
  if (!c.notice) {
    drawSquares(ctx, DOT, 74.5, 73.5, 3, look.dot);
    words(ctx, [[NET, TEXT, look.net], [cardWords().notice, TEXT, look.notice]], 105, base);
    return;
  }
  // The icon on the squares of the letters, its foot on their line and as tall as their capitals at most.
  const { icon, text } = c.notice;
  const rows = icon.slice(-DEPARTURE_MONO.cap);
  const wide = Math.max(0, ...rows.map((r) => r.length));
  if (wide) drawSquares(ctx, rows, 74.5, base - rows.length * TEXT.p, TEXT.p, look.net);
  if (text) drawText(ctx, text, wide ? 74.5 + (wide + 5) * TEXT.p : 74.5, base, TEXT, look.net);
}

export interface FaceOptions {
  /** Leave the avatar's window see-through, for what is inside the card. */
  hole?: boolean;
  /** The card's portrait (portrait.ts), to show in the window painted flat in place of the sprite. */
  portrait?: HTMLImageElement;
}

/** The front of `c`, on a canvas twice the layout's size. */
export function paintFace(c: LevelCard, look: Look, options: FaceOptions = {}): HTMLCanvasElement {
  return paint(c, look, options, null);
}

/** The front of `c`, and the relief of the letters cut into it at the layout's own size, for the shader. */
export function paintCarvedFace(c: LevelCard, look: Look, options: FaceOptions = {}): { face: HTMLCanvasElement; relief: HTMLCanvasElement } {
  const relief = blankRelief(CARD_W, CARD_H);
  return { face: paint(c, look, options, relief.getContext('2d')!), relief };
}

function paint(c: LevelCard, look: Look, options: FaceOptions, relief: CanvasRenderingContext2D | null): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = CARD_W * SCALE;
  canvas.height = CARD_H * SCALE;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(SCALE, SCALE);
  carveOn(ctx, carvingOf(c), relief);
  paintGround(ctx, look);
  corners(ctx, look.corner);

  // The notice line: who sends it, then the card's number.
  notice(ctx, c, look);
  drawText(ctx, `NS-${pad3(c.no)}/${pad3(c.of)}`, 928, 89.5, TEXT, look.number, { right: true });

  // LEVEL UP, with the fringe its letters have on the reference card, its squares a whole number of layout units
  // like the letters'. Cut into the card, it casts none of the shadow the reference's has.
  const unit = 17;
  ctx.globalAlpha = 0.85;
  ctx.fillStyle = look.titleFringe;
  fillTitle(ctx, 'LEVEL UP', 89 - 2.5, 178.5, unit);
  ctx.globalAlpha = 1;
  ctx.fillStyle = look.title;
  fillTitle(ctx, 'LEVEL UP', 89, 178.5, unit);
  carveSquares(ctx, titleSquares('LEVEL UP').squares, 89, 178.5, unit);

  // The levels: LV, the old one, an arrow, the new one in its box. The arrow and the box follow the old level's
  // width and the box fits the new one, as the reference cards have them with one digit and with two.
  const levels = 364;
  drawText(ctx, 'LV', 75.5, levels, MARK, look.lv);
  const arrow = 146 + drawText(ctx, String(c.levelFrom), 146, levels, LEVEL, look.from) + 30;
  // The arrow's middle level with the digits' middle.
  const box = arrow + drawText(ctx, '►', arrow, levels - 7.5, ARROW, look.arrow) + 32;
  const to = String(c.level);
  const tw = measure(to, LEVEL).width;
  const boxW = tw + 58;
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = look.box;
  ctx.strokeRect(box + 1.75, 298 + 1.75, boxW - 3.5, 84 - 3.5);
  drawText(ctx, to, box + (boxW - tw) / 2, levels, LEVEL, look.to, { shadow: look.titleShade });

  avatar(ctx, c, look, options);

  // Who it is: the name with its shadow, the subtitle, then SPEC (or TEAM), CREW and TIER.
  const said = cardWords();
  drawText(ctx, c.name, 522.5, 486, nameType(c.name, 930 - 522.5), look.name, { shadow: look.titleShade });
  drawText(ctx, cardText(c, 'subtitle'), 522.5, 534, TEXT, look.sub);
  const rows = [636, 717, 798];
  const values = 630;
  const facts: [string, string][] = [c.team ? [said.team, c.team] : [said.spec, c.spec || said.noClass], [said.crew, c.crew]];
  facts.forEach(([k, v], i) => {
    drawText(ctx, k, 522.5, rows[i], TEXT, look.key);
    drawText(ctx, v, values, rows[i], TEXT, look.value);
  });
  drawText(ctx, said.tier, 522.5, rows[2], TEXT, look.key);
  // HOLO and up a star before the tier, below it a round dot; the top tier's name in a rainbow.
  if (look.foil || c.tier.index >= 3) drawText(ctx, '★', values, rows[2], TEXT, look.mark);
  else drawSquares(ctx, DOT, values + 4.5, rows[2] - 18, 3, look.mark);
  const top = topTier(c);
  const named = values + 36 + drawText(ctx, cardText(c, 'tier'), values + 36, rows[2], TEXT, top ? rainbow : look.to, top ? { shadow: look.titleShade } : {});
  // The count at the right end, when there is room for it a space past the name.
  const count = `${c.tier.index}/${c.tier.of}`;
  if (named + measure(' ', TEXT).advance <= 926.5 - measure(count, TEXT).width) drawText(ctx, count, 926.5, rows[2], TEXT, look.count, { right: true });

  stats(ctx, c, look);
  experience(ctx, c, look);
  foot(ctx, c, look);
  carveOff(ctx);
  return canvas;
}

/** Where the face is foil (red), glitters (green) and shines (blue), at a quarter of the face's size. */
export function paintFaceMap(look: Look): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = CARD_W * MAP_SCALE;
  canvas.height = CARD_H * MAP_SCALE;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(MAP_SCALE, MAP_SCALE);
  // The frame: foil and glitter when the card has the silver frame, otherwise just shine.
  ctx.fillStyle = look.foil ? 'rgb(255 255 255)' : 'rgb(0 0 210)';
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  // The panel shines a little less than the frame, and at the top tier is foil in part; the avatar's sky glitters.
  roundRect(ctx, RIM, RIM, CARD_W - 2 * RIM, CARD_H - 2 * RIM, INNER_RADIUS);
  ctx.fillStyle = look.prism ? 'rgb(95 60 150)' : 'rgb(0 0 150)';
  ctx.fill();
  ctx.fillStyle = 'rgb(0 200 170)';
  ctx.fillRect(74, 422, 409, 406);
  return canvas;
}
