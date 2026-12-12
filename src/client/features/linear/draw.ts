import { boardTitle, boardNote, columnLabel, displayBoard } from './copy';
import { tr, trf } from '../../i18n';
// Draws a Linear board onto a canvas: the look of Linear's board view, three columns of cards, big
// enough to read on a whiteboard across the room.
import type { ColumnKey, LinearBoard, LinearColumn } from '../../../shared/linear';
import { clock, wrapLines } from './layout';

export const BOARD_W = 2048;
export const BOARD_H = 1024;

const SANS = '"Inter", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", system-ui, sans-serif';
const MONO = '"SF Mono", ui-monospace, Menlo, Consolas, monospace';

/** Linear's own colors for a board in its dark theme. */
const C = {
  bg: '#101012',
  header: '#16171a',
  column: '#17181b',
  card: '#222327',
  cardEdge: '#33353a',
  text: '#f4f5f7',
  muted: '#9b9ea6',
  dim: '#5c5f66',
  accent: '#7c85f5',
  warn: '#f2c94c',
  status: { todo: '#bec2c8', doing: '#f2c94c', done: '#5e6ad2' } as Record<ColumnKey, string>,
};

const PAD = 36;
const GAP = 24;
const HEAD_H = 132;
const COL_HEAD_H = 84;
const CARD_GAP = 12;

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/** Linear's status circle: a dashed ring for to do, a half-filled one for in progress, a check for done. */
function statusIcon(g: CanvasRenderingContext2D, key: ColumnKey, cx: number, cy: number, r: number) {
  const color = C.status[key];
  g.save();
  g.lineWidth = 5;
  g.strokeStyle = color;
  g.fillStyle = color;
  if (key === 'todo') {
    g.setLineDash([9, 7]);
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.stroke();
  } else if (key === 'doing') {
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.stroke();
    g.beginPath();
    g.moveTo(cx, cy);
    g.arc(cx, cy, r - 7, -Math.PI / 2, Math.PI / 2);
    g.closePath();
    g.fill();
  } else {
    g.beginPath();
    g.arc(cx, cy, r + 2, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = C.bg;
    g.lineWidth = 6;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(cx - r * 0.45, cy + 1);
    g.lineTo(cx - r * 0.1, cy + r * 0.38);
    g.lineTo(cx + r * 0.5, cy - r * 0.35);
    g.stroke();
  }
  g.restore();
}

function drawColumn(g: CanvasRenderingContext2D, col: LinearColumn, x: number, y: number, w: number, h: number) {
  g.fillStyle = C.column;
  roundRect(g, x, y, w, h, 22);
  g.fill();
  statusIcon(g, col.key, x + 52, y + COL_HEAD_H / 2, 20);
  g.textBaseline = 'middle';
  g.textAlign = 'left';
  g.fillStyle = C.text;
  g.font = `700 54px ${SANS}`;
  g.fillText(columnLabel(col.key), x + 92, y + COL_HEAD_H / 2 + 2);
  const labelW = g.measureText(columnLabel(col.key)).width;
  g.fillStyle = C.muted;
  g.font = `600 48px ${SANS}`;
  g.fillText(String(col.total), x + 92 + labelW + 20, y + COL_HEAD_H / 2 + 2);

  const left = h - COL_HEAD_H - 14;
  const cardH = Math.floor((left - CARD_GAP * 4) / 5);
  const cx = x + 16;
  const cw = w - 32;
  if (!col.cards.length) return;
  col.cards.forEach((card, i) => {
    const cy = y + COL_HEAD_H + i * (cardH + CARD_GAP);
    g.fillStyle = C.card;
    roundRect(g, cx, cy, cw, cardH, 16);
    g.fill();
    g.strokeStyle = C.cardEdge;
    g.lineWidth = 2;
    g.stroke();
    // Number, with the status circle to its left, like a card in Linear.
    g.textAlign = 'left';
    g.font = `600 33px ${MONO}`;
    g.fillStyle = C.muted;
    g.textBaseline = 'alphabetic';
    g.fillText(card.identifier, cx + 24, cy + 44);
    g.font = `600 43px ${SANS}`;
    g.fillStyle = col.key === 'done' ? C.muted : C.text;
    const lines = wrapLines((t) => g.measureText(t).width, card.title, cw - 48, 2);
    lines.forEach((line, j) => g.fillText(line, cx + 24, cy + 44 + 49 * (j + 1)));
  });
  if (col.total > col.cards.length) {
    g.textAlign = 'right';
    g.textBaseline = 'alphabetic';
    g.fillStyle = C.muted;
    g.font = `600 34px ${SANS}`;
    g.fillText(trf("{0} more cards", col.total - col.cards.length), x + w - 26, y + COL_HEAD_H - 28);
  }
}

/** Paints `board` over the whole canvas, leaving empty columns blank. */
export function drawBoard(canvas: HTMLCanvasElement, board: LinearBoard | null) {
  if (board) board = displayBoard(board);
  const g = canvas.getContext('2d')!;
  canvas.width = BOARD_W;
  canvas.height = BOARD_H;
  g.fillStyle = C.bg;
  g.fillRect(0, 0, BOARD_W, BOARD_H);
  // Header.
  g.fillStyle = C.header;
  g.fillRect(0, 0, BOARD_W, HEAD_H);
  g.fillStyle = C.accent;
  roundRect(g, PAD, 32, 68, 68, 18);
  g.fill();
  g.fillStyle = '#fff';
  g.font = `800 46px ${SANS}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('L', PAD + 34, 68);
  g.textAlign = 'left';
  g.fillStyle = C.text;
  g.font = `800 84px ${SANS}`;
  g.fillText(board ? boardTitle(board) : 'Linear', PAD + 94, 52, 760);
  g.fillStyle = C.muted;
  g.font = `600 38px ${SANS}`;
  g.fillText(board ? (board.kind === 'today' ? tr("Linear · Today’s tagged issues") : board.kind === 'project' ? tr("Linear · Project board") : 'Linear') : 'Linear', PAD + 94, 108, 850);
  g.textAlign = 'right';
  const hasCards = board?.columns.some(col => col.cards.length > 0);
  const hint = hasCards ? (board?.note ? boardNote(board.note) : undefined) ?? (board?.readAt ? trf("Updated {0} · Click to open Linear", clock(board.readAt)) : '') : '';
  g.fillStyle = board?.note ? C.warn : C.muted;
  g.font = `600 38px ${SANS}`;
  g.fillText(hint, BOARD_W - PAD, 70, 1000);

  if (!board) return;
  const colW = (BOARD_W - PAD * 2 - GAP * 2) / 3;
  const top = HEAD_H + 20;
  const colH = BOARD_H - top - 24;
  board.columns.forEach((col, i) => drawColumn(g, col, PAD + i * (colW + GAP), top, colW, colH));
}
