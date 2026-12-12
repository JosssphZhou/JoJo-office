import { tr } from '../../i18n';
import { NOTES_SHOWN, type GuestNote } from '../../../shared/reception';
import { SCENE, sceneFont, sceneText } from '../../world/scene-text';
import { SCENE_WEIGHT } from '../../world/scene-type';
import { wrapLines } from '../../world/scene-wrap';

// The board behind the reception desk: the guestbook's newest notes pinned up on it as paper notes, newest
// at the top left, a new one pushing the oldest off. A dark board with its name across the top, as the
// office's other boards and signs are drawn (SCENE.sign, white letters).

/** The canvas the board is painted on, and how it's laid out: four notes across, three down. */
export const BOARD_PX = { w: 1280, h: 896 } as const;
const COLS = 4;
const ROWS = Math.ceil(NOTES_SHOWN / COLS);
const TITLE_H = 132;
const PAD = 26;
const GAP = 18;
/** The papers' colors, a note's by its place in the book, and a little tilt each so they look pinned by hand. */
const PAPERS = ['#fff3b0', '#d8f3dc', '#ffd6e0', '#d6eaff', '#ffe5c2', '#e8dcff'];
const TILT = [-0.035, 0.025, -0.015, 0.04, -0.03, 0.02, 0.035, -0.025, 0.015, -0.04, 0.03, -0.02];
/** Where a note's words go on its paper (px from its top): the first line's baseline, and the lowest one's above the name. */
const TEXT_TOP = 64;
const TEXT_BOTTOM = 182;
/** The sizes a note's words are tried at, biggest first: a long note gets smaller letters and more lines, not cut short. */
const TEXT_PX = [30, 28, 26, 24, 22, 20];
/** The ink on a note, its name's, and the visitor tag's colors. */
const INK = '#3a2a1e';
const BY = '#7a5a45';
const VISITOR = { fill: '#5cb8ea', ink: '#ffffff' };

/** Paints the board: its name, and a paper note for each of `notes` (the newest first), or a line saying there are none yet. */
export function paintBoard(c: HTMLCanvasElement, notes: readonly GuestNote[]) {
  c.width = BOARD_PX.w;
  c.height = BOARD_PX.h;
  const g = c.getContext('2d')!;
  const { w: W, h: H } = BOARD_PX;
  g.fillStyle = SCENE.sign;
  g.fillRect(0, 0, W, H);
  const light = g.createLinearGradient(0, 0, 0, H);
  light.addColorStop(0, 'rgba(255, 255, 255, 0.08)');
  light.addColorStop(1, 'rgba(255, 255, 255, 0)');
  g.fillStyle = light;
  g.fillRect(0, 0, W, H);
  g.beginPath();
  g.roundRect(10, 10, W - 20, H - 20, 18);
  g.lineWidth = 4;
  g.strokeStyle = 'rgba(255, 255, 255, 0.2)';
  g.stroke();

  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#ffffff';
  g.font = sceneFont(SCENE_WEIGHT.title, 70);
  sceneText(g, tr("Visitor messages"), W / 2, TITLE_H / 2 + 8);

  if (!notes.length) {
    g.font = sceneFont(SCENE_WEIGHT.body, 46);
    g.fillStyle = 'rgba(255, 255, 255, 0.55)';
    sceneText(g, tr("No messages yet"), W / 2, TITLE_H + (H - TITLE_H) / 2);
    return;
  }
  const cellW = (W - PAD * 2 - GAP * (COLS - 1)) / COLS;
  const cellH = (H - TITLE_H - PAD - GAP * (ROWS - 1)) / ROWS;
  notes.slice(0, NOTES_SHOWN).forEach((note, i) => {
    const x = PAD + (i % COLS) * (cellW + GAP);
    const y = TITLE_H + Math.floor(i / COLS) * (cellH + GAP);
    paper(g, note, x, y, cellW, cellH, PAPERS[i % PAPERS.length], TILT[i % TILT.length]);
  });
}

/**
 * `text` as big as it fits on a paper `inner` px wide, with as many lines as fit at each size: its lines and their
 * spacing, with the font left set for them. Only what doesn't fit even at the smallest size is cut, with "…".
 */
function fitNote(g: CanvasRenderingContext2D, text: string, inner: number) {
  let fit = { lines: [] as string[], gap: 0 };
  for (const px of TEXT_PX) {
    g.font = sceneFont(SCENE_WEIGHT.body, px);
    const gap = Math.round(px * 1.27);
    const { lines, cut } = wrapLines((t) => g.measureText(t).width, text, inner, Math.floor((TEXT_BOTTOM - TEXT_TOP) / gap) + 1);
    fit = { lines, gap };
    if (!cut) break;
  }
  return fit;
}

/** One note on its paper: the words, wrapped, and under them who wrote it (tagged when a visitor did), with a pin at the top. */
function paper(g: CanvasRenderingContext2D, note: GuestNote, x: number, y: number, w: number, h: number, color: string, tilt: number) {
  g.save();
  g.translate(x + w / 2, y + h / 2);
  g.rotate(tilt);
  g.shadowColor = 'rgba(0, 0, 0, 0.35)';
  g.shadowBlur = 10;
  g.shadowOffsetY = 5;
  g.fillStyle = color;
  g.beginPath();
  g.roundRect(-w / 2, -h / 2, w, h, 10);
  g.fill();
  g.shadowColor = 'transparent';
  // The pin.
  g.fillStyle = '#c93a46';
  g.beginPath();
  g.arc(0, -h / 2 + 16, 9, 0, Math.PI * 2);
  g.fill();

  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
  g.fillStyle = INK;
  const { lines, gap } = fitNote(g, note.text, w - 36);
  lines.forEach((line, i) => g.fillText(line, -w / 2 + 18, -h / 2 + TEXT_TOP + i * gap));

  // Who wrote it, along the bottom: a visitor's with the tag in front.
  g.font = sceneFont(SCENE_WEIGHT.strong, 24);
  let nx = -w / 2 + 18;
  const ny = h / 2 - 20;
  if (note.visitor) {
    const tag = tr("Visitor");
    g.font = sceneFont(SCENE_WEIGHT.strong, 20);
    const tw = g.measureText(tag).width + 16;
    g.fillStyle = VISITOR.fill;
    g.beginPath();
    g.roundRect(nx, ny - 21, tw, 28, 14);
    g.fill();
    g.fillStyle = VISITOR.ink;
    g.fillText(tag, nx + 8, ny);
    nx += tw + 8;
    g.font = sceneFont(SCENE_WEIGHT.strong, 24);
  }
  g.fillStyle = BY;
  const room = w / 2 - 18 - nx;
  let name = note.name;
  while (name.length > 1 && g.measureText(name).width > room) name = name.slice(0, -1);
  g.fillText(name === note.name ? name : `${name}…`, nx, ny);
  g.restore();
}
