// The card's LEVEL UP in the reference card's own blocky letters, each drawn on a grid five squares high, read
// off the photo square by square. Drawn as filled squares, so it is sharp at any size and needs no font.

const GLYPHS: Record<string, string[]> = {
  L: ['##..', '##..', '##..', '##..', '####'],
  E: ['####', '##..', '####', '##..', '####'],
  V: ['##..##', '##..##', '.####.', '.####.', '..##..'],
  U: ['##.##', '##.##', '##.##', '##.##', '.###.'],
  P: ['####.', '##.##', '####.', '##...', '##...'],
};
/** Squares between two letters, and between the two words. */
const GAP = 2;
const SPACE = 6;

/** The squares of `text`, in grid units from its top left corner, and its width in squares. */
export function titleSquares(text: string): { squares: [number, number][]; width: number } {
  const squares: [number, number][] = [];
  let x = 0;
  for (const ch of text) {
    if (ch === ' ') {
      x += SPACE - GAP;
      continue;
    }
    const rows = GLYPHS[ch];
    if (!rows) continue;
    rows.forEach((row, y) => [...row].forEach((c, i) => c === '#' && squares.push([x + i, y])));
    x += rows[0].length + GAP;
  }
  return { squares, width: x - GAP };
}

/** Fills `text`'s squares, `unit` a side, with (x, y) its top left corner. */
export function fillTitle(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, unit: number) {
  const { squares } = titleSquares(text);
  ctx.beginPath();
  // A hair of overlap so neighboring squares never show a seam between them.
  for (const [i, j] of squares) ctx.rect(x + i * unit - 0.05, y + j * unit - 0.05, unit + 0.1, unit + 0.1);
  ctx.fill();
}
