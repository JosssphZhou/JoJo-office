// The dispatcher machine's look, the game look the office's new interface is moving to: cream cards with a thick
// deep-cocoa outline, a step of shadow under each, and rounded letters. Its colors live here until the game look's
// own stylesheet has them (feat/game-ui); letter.css takes the same values as CSS variables. Also the three idle
// pictures the reels show while nothing is being dispatched: a letter, the owl and a ticket.
import { SCENE_FONT, sceneText } from '../../world/scene-text';

export const LOOK = {
  // The game look's palette (feat/game-ui, src/client/styles/palette.css): --game-cream, --game-paper, --game-cocoa and the rest.
  cream: '#fff3dc',
  paper: '#fffaf0',
  butter: '#ffe7a3',
  cocoa: '#4a3426',
  muted: '#7a5a45',
  line: '#f3d4a2',
  coral: '#c93a46',
  gold: '#ffc93c',
  mint: '#74c447',
  sky: '#5cb8ea',
  owl: '#f4f1ea',
} as const;

/** Rounded letters where the system has them, the scene's own font for the rest. */
export const roundFont = (weight: number, px: number) => `${weight} ${px}px 'Fredoka', 'Yuanti SC', 'SF Pro Rounded', ui-rounded, ${SCENE_FONT}`;

export function text(g: CanvasRenderingContext2D, s: string, x: number, y: number, color: string) {
  g.fillStyle = color;
  sceneText(g, s, x, y);
}

/** A card: `fill` with a `line`-wide cocoa outline (or `edge`), on a step of shadow `step` deep. */
export function card(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, fill: string, line: number, step: number, edge: string = LOOK.cocoa) {
  g.fillStyle = edge;
  g.beginPath();
  g.roundRect(x, y + step, w, h, r);
  g.fill();
  g.fillStyle = fill;
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  g.fill();
  g.lineWidth = line;
  g.strokeStyle = edge;
  g.lineJoin = 'round';
  g.beginPath();
  g.roundRect(x + line / 2, y + line / 2, w - line, h - line, Math.max(2, r - line / 2));
  g.stroke();
}

export type Idle = 'letter' | 'owl' | 'ticket';
/** What each reel shows while idle. */
export const IDLE_ICONS: readonly Idle[] = ['letter', 'owl', 'ticket'];

/** One of the idle pictures, `size` wide, centered on (x, y). */
export function drawIdle(g: CanvasRenderingContext2D, what: Idle, x: number, y: number, size: number) {
  const s = size / 100;
  g.save();
  g.translate(x, y);
  g.scale(s, s);
  g.lineJoin = 'round';
  g.lineCap = 'round';
  g.lineWidth = 7;
  g.strokeStyle = LOOK.cocoa;
  if (what === 'letter') {
    g.fillStyle = LOOK.paper;
    g.beginPath();
    g.roundRect(-46, -32, 92, 64, 10);
    g.fill();
    g.stroke();
    g.beginPath();
    g.moveTo(-42, -26);
    g.lineTo(0, 6);
    g.lineTo(42, -26);
    g.stroke();
    // The seal.
    g.fillStyle = LOOK.coral;
    g.beginPath();
    g.arc(0, 8, 11, 0, Math.PI * 2);
    g.fill();
    g.lineWidth = 4;
    g.stroke();
  } else if (what === 'owl') {
    g.fillStyle = LOOK.owl;
    g.beginPath();
    g.ellipse(0, 6, 40, 44, 0, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    // Ear tufts.
    for (const side of [-1, 1]) {
      g.beginPath();
      g.moveTo(side * 30, -26);
      g.lineTo(side * 38, -46);
      g.lineTo(side * 14, -36);
      g.fill();
      g.stroke();
    }
    for (const side of [-1, 1]) {
      g.fillStyle = LOOK.gold;
      g.beginPath();
      g.arc(side * 16, -2, 13, 0, Math.PI * 2);
      g.fill();
      g.lineWidth = 5;
      g.stroke();
      g.fillStyle = LOOK.cocoa;
      g.beginPath();
      g.arc(side * 16, -1, 5.5, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = LOOK.coral;
    g.beginPath();
    g.moveTo(-7, 12);
    g.lineTo(7, 12);
    g.lineTo(0, 24);
    g.closePath();
    g.fill();
    g.lineWidth = 4;
    g.stroke();
  } else {
    // A ticket with notched ends, the kind the machine prints.
    g.fillStyle = LOOK.butter;
    g.beginPath();
    g.moveTo(-44, -28);
    g.lineTo(44, -28);
    g.lineTo(44, -10);
    g.arc(44, 0, 10, -Math.PI / 2, Math.PI / 2, true);
    g.lineTo(44, 28);
    g.lineTo(-44, 28);
    g.lineTo(-44, 10);
    g.arc(-44, 0, 10, Math.PI / 2, -Math.PI / 2, true);
    g.closePath();
    g.fill();
    g.stroke();
    g.lineWidth = 5;
    g.setLineDash([7, 8]);
    g.beginPath();
    g.moveTo(-18, -22);
    g.lineTo(-18, 22);
    g.stroke();
    g.setLineDash([]);
    for (const [y, w] of [[-10, 34], [6, 24]] as const) {
      g.beginPath();
      g.moveTo(-4, y);
      g.lineTo(-4 + w, y);
      g.stroke();
    }
  }
  g.restore();
}
