// The cards' letters, drawn square by square from a pixel font's table (fonts/*.ts) rather than through the
// browser's text: every square is a whole number of canvas pixels, so the letters are as sharp and as square as
// LEVEL UP and the figure, at whatever size the card sets them. A shadow is the letters again, one square down
// and right, under them. A letter a font does not have comes from the font set aside for the rest (setOtherLetters),
// the Chinese one on the Chinese page, on the same squares, so a line can mix the two. On a canvas being carved
// (carveOn) the letters are cut into the card as a laser cuts: every square a pit with sloped sides, the sides
// toward the light in shadow and the far ones lit, and a relief of the pits drawn beside it for the shader
// (holo.ts) to light them by as the card turns.

export interface PixelFont {
  /** How many squares tall its capitals are. */
  cap: number;
  /** Each letter as [advance, left, top, rows]: the squares the pen moves on, where the letter's squares start
   * right of the pen and above the baseline, and its rows from the top with | between them, # for a square. */
  glyphs: Record<string, readonly [number, number, number, string]>;
  /** Letters that all fill the same cell, many of them: each letter followed by its size × size squares, row by
   * row from the top left, six to a base64 letter, the first square the highest bit. */
  cells?: { size: number; left: number; top: number; advance: number; letters: string };
}

export interface Type {
  font: PixelFont;
  /** A square's side, in layout units: a whole number, so a square is a whole number of canvas pixels. */
  p: number;
  /** Digits each in a cell as wide as the widest, a square apart, so numbers line up and a 1 takes a digit's room. */
  figures?: boolean;
}

type Glyph = { advance: number; left: number; top: number; rows: string[] };
const parsed = new WeakMap<PixelFont, Map<string, Glyph>>();
const digitCells = new WeakMap<PixelFont, number>();
const cellIndex = new WeakMap<PixelFont, Map<string, number>>();
const warned = new Set<string>();
const DIGITS = '0123456789';
const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
let others: PixelFont | null = null;

/** The font the letters no other font has come from, or null for none. */
export function setOtherLetters(font: PixelFont | null) {
  others = font;
}

/** `ch` from the font's cells, cut down to its ink, or undefined when it has none for it. */
function fromCells(font: PixelFont, ch: string): Glyph | undefined {
  const c = font.cells;
  if (!c) return undefined;
  let index = cellIndex.get(font);
  if (!index) {
    index = new Map();
    const step = 1 + Math.ceil((c.size * c.size) / 6);
    for (let i = 0; i < c.letters.length; i += step) index.set(c.letters[i], i + 1);
    cellIndex.set(font, index);
  }
  const at = index.get(ch);
  if (at === undefined) return undefined;
  let bits = '';
  for (let i = 0; bits.length < c.size * c.size; i++) bits += BASE64.indexOf(c.letters[at + i]).toString(2).padStart(6, '0');
  const rows = Array.from({ length: c.size }, (_, j) => bits.slice(j * c.size, (j + 1) * c.size).replace(/1/g, '#').replace(/0/g, '.'));
  const used = rows.map((r) => r.includes('#'));
  const top = used.indexOf(true);
  if (top < 0) return { advance: c.advance, left: 0, top: 0, rows: [] };
  const bottom = used.lastIndexOf(true) + 1;
  const columns = [...Array(c.size).keys()].filter((i) => rows.some((r) => r[i] === '#'));
  const [a, b] = [columns[0], columns[columns.length - 1] + 1];
  return { advance: c.advance, left: c.left + a, top: c.top - top, rows: rows.slice(top, bottom).map((r) => r.slice(a, b)) };
}

/** `ch` in `font` alone, or undefined when it does not have it. */
function own(font: PixelFont, ch: string): Glyph | undefined {
  const raw = font.glyphs[ch];
  if (raw) return { advance: raw[0], left: raw[1], top: raw[2], rows: raw[3] ? raw[3].split('|') : [] };
  return fromCells(font, ch);
}

function glyphOf(font: PixelFont, ch: string): Glyph {
  let table = parsed.get(font);
  if (!table) parsed.set(font, (table = new Map()));
  let g = table.get(ch);
  if (g) return g;
  g = own(font, ch) ?? (others && others !== font ? own(others, ch) : undefined);
  if (g) {
    table.set(ch, g);
    return g;
  }
  // A letter no font has shows as a block the size of a capital, never as nothing. It is not kept, so the letter
  // shows once the font that has it is set aside for the rest.
  if (!warned.has(ch)) console.warn(`level cards: no pixel letter for ${JSON.stringify(ch)}`);
  warned.add(ch);
  const space = font.glyphs[' ']?.[0] ?? font.cap;
  return { advance: space, left: 1, top: font.cap, rows: Array(font.cap).fill('#'.repeat(Math.max(1, space - 2))) };
}

/** The width of the font's widest digit, in squares. */
function digitCell(font: PixelFont): number {
  let cell = digitCells.get(font);
  if (cell === undefined) digitCells.set(font, (cell = Math.max(...[...DIGITS].map((d) => glyphOf(font, d).rows[0]?.length ?? 0))));
  return cell;
}

/** Where each letter's squares start, in squares from the pen's start; where the ink starts and ends; where the
 * pen ends up. */
function layout(text: string, type: Type) {
  const placed: { g: Glyph; at: number }[] = [];
  let pen = 0;
  let inkLeft = Infinity;
  let inkRight = -Infinity;
  for (const ch of text) {
    const g = glyphOf(type.font, ch);
    const width = g.rows[0]?.length ?? 0;
    if (type.figures && DIGITS.includes(ch)) {
      const cell = digitCell(type.font);
      placed.push({ g, at: pen + Math.floor((cell - width) / 2) - g.left });
      inkLeft = Math.min(inkLeft, pen);
      inkRight = Math.max(inkRight, pen + cell);
      pen += cell + 1;
      continue;
    }
    placed.push({ g, at: pen });
    if (width) {
      inkLeft = Math.min(inkLeft, pen + g.left);
      inkRight = Math.max(inkRight, pen + g.left + width);
    }
    pen += g.advance;
  }
  if (inkLeft > inkRight) inkLeft = inkRight = 0;
  return { placed, inkLeft, inkRight, pen };
}

/** Where `text`'s ink starts right of the pen and how wide it is, and how far the pen moves, in layout units. */
export function measure(text: string, type: Type): { left: number; width: number; advance: number } {
  const { inkLeft, inkRight, pen } = layout(text, type);
  return { left: inkLeft * type.p, width: (inkRight - inkLeft) * type.p, advance: pen * type.p };
}

/** `v` moved onto the canvas's own pixels, of which the context's scale says how many make a layout unit. */
function snap(ctx: CanvasRenderingContext2D, v: number) {
  const k = ctx.getTransform().a;
  return Math.round(v * k) / k;
}

/** Adds squares to the current path: `rows` from the top, # for a square, the top left one at (x, y). */
function addSquares(ctx: CanvasRenderingContext2D, rows: readonly string[], x: number, y: number, p: number) {
  rows.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) if (row[i] === '#') ctx.rect(x + i * p, y + j * p, p, p);
  });
}

/** How deep the letters are cut and what lines the cuts, 0 to 1: the plain card's matte cut, the metal edges of
 * the cards above it, and the laser's rainbow in the cuts of the top tier's (looks.ts). */
export interface Carving {
  depth: number;
  metal: number;
  laser: number;
}

/** The canvases being carved, each with its relief: a canvas a layout unit to a pixel, where red and green are
 * which way a pit's side faces (x right, y up, 128 flat) and blue is where the cuts are. */
const carving = new WeakMap<CanvasRenderingContext2D, { cut: Carving; relief: CanvasRenderingContext2D | null }>();

/** The letters drawn on `ctx` from now on are cut into it as `cut` says, and drawn into `relief` too. */
export function carveOn(ctx: CanvasRenderingContext2D, cut: Carving, relief: CanvasRenderingContext2D | null = null) {
  carving.set(ctx, { cut, relief });
}

/** The letters drawn on `ctx` from now on are painted, not cut. */
export function carveOff(ctx: CanvasRenderingContext2D) {
  carving.delete(ctx);
}

/** A relief for a canvas carved at `width` × `height` layout units: flat, with no cuts yet. */
export function blankRelief(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = 'rgb(128 128 0)';
  ctx.fillRect(0, 0, width, height);
  return canvas;
}

/** The four sides of a square pit `p` across with sides `b` wide, its top left corner at (x, y): top, left, bottom
 * and right, each with the way it faces in the card (x right, y up). The first two face away from the light. */
function sides(x: number, y: number, p: number, b: number): [number, number, [number, number][]][] {
  const [x1, y1] = [x + p, y + p];
  return [
    [0, -1, [[x, y], [x1, y], [x1 - b, y + b], [x + b, y + b]]],
    [1, 0, [[x, y], [x + b, y + b], [x + b, y1 - b], [x, y1]]],
    [0, 1, [[x, y1], [x + b, y1 - b], [x1 - b, y1 - b], [x1, y1]]],
    [-1, 0, [[x1, y], [x1, y1], [x1 - b, y1 - b], [x1 - b, y + b]]],
  ];
}

function outline(ctx: CanvasRenderingContext2D, corners: [number, number][]) {
  corners.forEach(([cx, cy], n) => (n ? ctx.lineTo(cx, cy) : ctx.moveTo(cx, cy)));
  ctx.closePath();
}

/** Cuts the squares at `cells` (in squares from (x, y), the top left corner of the first) into `ctx` when it is
 * being carved, and into its relief. A side open to the card is cut full; a side against the next square of the
 * same letter half as deep, so each square still shows as a pit of its own. */
export function carveSquares(ctx: CanvasRenderingContext2D, cells: readonly (readonly [number, number])[], x: number, y: number, p: number) {
  const on = carving.get(ctx);
  if (!on || !cells.length) return;
  const { cut, relief } = on;
  const taken = new Set(cells.map(([i, j]) => `${i},${j}`));
  // Whether the side facing (fx, fy) looks onto the card rather than onto the next square.
  const open = (i: number, j: number, fx: number, fy: number) => !taken.has(`${i - fx},${j + fy}`);
  // On the canvas: the floor a little darker than the ink, and in the shadow of the sides facing away from the
  // light, which are dark, while the others are lit; each a whole number of canvas pixels wide. Where a square
  // meets the next of the same letter the seam is faint, so the letter reads as one cut made square by square.
  const k = ctx.getTransform().a;
  const b = Math.max(1, Math.round(p * k * 0.18)) / k;
  ctx.save();
  ctx.beginPath();
  for (const [i, j] of cells) ctx.rect(x + i * p, y + j * p, p, p);
  ctx.fillStyle = `rgb(0 0 0 / ${0.2 * cut.depth})`;
  ctx.fill();
  const shades: [number, boolean, string, number][] = [
    [2.2, true, '0 0 0', 0.28],
    [1, true, '0 0 0', 0.62],
    [1, false, '0 0 0', 0.14],
    [1, true, '255 255 255', 0.3 + 0.4 * cut.metal],
    [1, false, '255 255 255', 0.05 + 0.1 * cut.metal],
  ];
  for (const [wide, whole, rgb, alpha] of shades) {
    const shaded = rgb === '0 0 0';
    ctx.beginPath();
    for (const [i, j] of cells) {
      sides(x + i * p, y + j * p, p, b * wide).forEach(([fx, fy, corners], n) => {
        if (n < 2 === shaded && open(i, j, fx, fy) === whole) outline(ctx, corners);
      });
    }
    ctx.fillStyle = `rgb(${rgb} / ${alpha * cut.depth})`;
    ctx.fill();
  }
  ctx.restore();
  if (!relief) return;
  // In the relief: the same pits on its own grid, which way each side faces in red and green, the cut in blue.
  const [rx, ry] = [Math.round(x), Math.round(y)];
  const rb = Math.max(1, Math.round(p * 0.25));
  relief.beginPath();
  for (const [i, j] of cells) relief.rect(rx + i * p, ry + j * p, p, p);
  relief.fillStyle = 'rgb(128 128 255)';
  relief.fill();
  for (const [i, j] of cells) {
    for (const [fx, fy, corners] of sides(rx + i * p, ry + j * p, p, rb)) {
      const slant = open(i, j, fx, fy) ? 100 : 55;
      relief.beginPath();
      outline(relief, corners);
      relief.fillStyle = `rgb(${128 + fx * slant} ${128 + fy * slant} 255)`;
      relief.fill();
    }
  }
}

/** Where `rows`' squares are, # for a square, the top left one at (i, j). */
function squaresOf(rows: readonly string[], i: number, j: number): [number, number][] {
  const out: [number, number][] = [];
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) if (row[x] === '#') out.push([i + x, j + y]);
  });
  return out;
}

export interface TextOptions {
  /** `x` is where the ink ends rather than where it starts. */
  right?: boolean;
  /** The color of a shadow one square down and right of the letters. */
  shadow?: string;
}

/** A color for each column of squares, counted from where the ink starts, of `columns` in all. */
export type ColumnColor = (column: number, columns: number) => string;

/** `text` with its ink starting at `x` (or ending there), sitting on `baseline`, in one color or a color for each
 * column of squares. Returns the ink's width. */
export function drawText(ctx: CanvasRenderingContext2D, text: string, x: number, baseline: number, type: Type, color: string | ColumnColor, options: TextOptions = {}): number {
  const { p } = type;
  const { placed, inkLeft, inkRight } = layout(text, type);
  const width = (inkRight - inkLeft) * p;
  const x0 = snap(ctx, (options.right ? x - width : x) - inkLeft * p);
  const y0 = snap(ctx, baseline);
  const paint = (offset: number, fill: string) => {
    ctx.beginPath();
    for (const { g, at } of placed) addSquares(ctx, g.rows, x0 + offset + (at + g.left) * p, y0 + offset - g.top * p, p);
    ctx.fillStyle = fill;
    ctx.fill();
  };
  // A cut letter casts no shadow: it is below the card, not on it.
  if (options.shadow && !carving.has(ctx)) paint(p, options.shadow);
  if (typeof color === 'string') paint(0, color);
  else {
    // Column by column: every square of a column, whichever letter it is in, in that column's color.
    const columns = inkRight - inkLeft;
    for (let column = 0; column < columns; column++) {
      ctx.beginPath();
      for (const { g, at } of placed) {
        const i = inkLeft + column - at - g.left;
        g.rows.forEach((row, j) => {
          if (row[i] === '#') ctx.rect(x0 + (inkLeft + column) * p, y0 + (j - g.top) * p, p, p);
        });
      }
      ctx.fillStyle = color(column, columns);
      ctx.fill();
    }
  }
  if (carving.has(ctx)) carveSquares(ctx, placed.flatMap(({ g, at }) => squaresOf(g.rows, at + g.left, -g.top)), x0, y0, p);
  return width;
}

/** A shape drawn as squares: `rows` from the top, # for a square, its top left corner at (x, y). */
export function drawSquares(ctx: CanvasRenderingContext2D, rows: readonly string[], x: number, y: number, p: number, color: string) {
  const [x0, y0] = [snap(ctx, x), snap(ctx, y)];
  ctx.beginPath();
  addSquares(ctx, rows, x0, y0, p);
  ctx.fillStyle = color;
  ctx.fill();
  carveSquares(ctx, squaresOf(rows, 0, 0), x0, y0, p);
}
