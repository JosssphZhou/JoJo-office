// A card's back, which a flick shows for a moment: the same frame and panel as its face, the corner marks, and
// in the middle a big pixel star in the card's color over our name (or the words of the card's own notice line)
// and the card's number, in the face's letters, cut as the face's are.
import type { LevelCard } from '../../shared/level-cards';
import { CARD_H, CARD_W, corners, paintGround } from './face';
import { DEPARTURE_MONO } from './fonts/departure-mono';
import { JERSEY_10 } from './fonts/jersey-10';
import { carvingOf, type Look } from './looks';
import { carveOff, carveOn, drawText, measure, type Type } from './pixel-type';

const NAME: Type = { font: JERSEY_10, p: 4 };
const NUMBER: Type = { font: DEPARTURE_MONO, p: 3 };

/** The star, square by square, 15 wide. */
const STAR = [
  '.......#.......',
  '......###......',
  '......###......',
  '.....#####.....',
  '###############',
  '.#############.',
  '..###########..',
  '...#########...',
  '...#########...',
  '..####...####..',
  '..###.....###..',
  '.##.........##.',
];

function centered(ctx: CanvasRenderingContext2D, text: string, baseline: number, type: Type, color: string, shadow?: string) {
  drawText(ctx, text, CARD_W / 2 - measure(text, type).width / 2, baseline, type, color, { shadow });
}

/** The back of `c`, at the layout's own size: it is only ever seen in passing. */
export function paintBack(c: LevelCard, look: Look): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  const ctx = canvas.getContext('2d')!;
  paintGround(ctx, look);
  corners(ctx, look.corner);

  ctx.strokeStyle = look.corner;
  ctx.globalAlpha = 0.5;
  ctx.lineWidth = 3;
  ctx.strokeRect(70, 70, CARD_W - 140, CARD_H - 140);
  ctx.globalAlpha = 0.25;
  ctx.strokeRect(92, 92, CARD_W - 184, CARD_H - 184);
  ctx.globalAlpha = 1;

  const glow = ctx.createRadialGradient(CARD_W / 2, 600, 0, CARD_W / 2, 600, 380);
  glow.addColorStop(0, look.halo);
  glow.addColorStop(1, 'transparent');
  ctx.globalAlpha = 0.45;
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  ctx.globalAlpha = 1;

  const unit = 28;
  const x0 = CARD_W / 2 - (STAR[0].length * unit) / 2;
  const y0 = 600 - (STAR.length * unit) / 2;
  for (const [fill, dx, dy] of [[look.titleShade, 5, 5], [look.title, 0, 0]] as const) {
    ctx.fillStyle = fill;
    STAR.forEach((row, j) => [...row].forEach((ch, i) => ch === '#' && ctx.fillRect(x0 + i * unit + dx - 0.2, y0 + j * unit + dy - 0.2, unit + 0.4, unit + 0.4)));
  }

  carveOn(ctx, carvingOf(c));
  centered(ctx, c.notice?.text || 'HERDR//NET', 1010, NAME, look.net, look.titleShade);
  centered(ctx, `NS-${String(c.no).padStart(3, '0')}/${String(c.of).padStart(3, '0')}`, 1085, NUMBER, look.number);
  carveOff(ctx);
  return canvas;
}
