import { tr } from '../../i18n';
// What the boss's monitor shows while no game is on it: a card table with a fan of playing cards and a
// jester, all drawn here with canvas shapes (nothing is copied from the game). The 16:9 canvas is a texture
// on the monitor's screen; the prompt at the bottom pulses a little so the screen looks switched on.
import * as THREE from 'three';
import { fillRuns } from '../../world/scene-text';

export const SCREEN_PX = { w: 1280, h: 720 } as const;

const FONT = 'Nunito, "PingFang SC", ui-rounded, system-ui, sans-serif';
const INK = '#1b1030';
const GOLD = '#ffd166';

const SUITS = {
  spade: { glyph: '♠', color: '#1b1030' },
  heart: { glyph: '♥', color: '#e63946' },
  diamond: { glyph: '♦', color: '#e63946' },
  club: { glyph: '♣', color: '#1b1030' },
} as const;

/** One playing card, standing on its bottom edge at the origin of the current transform. */
function card(g: CanvasRenderingContext2D, w: number, h: number, face: () => void) {
  g.save();
  g.shadowColor = 'rgba(0,0,0,0.45)';
  g.shadowBlur = 22;
  g.shadowOffsetY = 8;
  g.fillStyle = '#fffaf0';
  g.beginPath();
  g.roundRect(-w / 2, -h, w, h, 22);
  g.fill();
  g.shadowColor = 'transparent';
  g.lineWidth = 4;
  g.strokeStyle = INK;
  g.stroke();
  g.beginPath();
  g.roundRect(-w / 2 + 12, -h + 12, w - 24, h - 24, 14);
  g.lineWidth = 2;
  g.strokeStyle = 'rgba(27,16,48,0.18)';
  g.stroke();
  g.translate(0, -h / 2);
  face();
  g.restore();
}

/** A rank and a suit in the corners and one big suit in the middle. */
function pip(g: CanvasRenderingContext2D, w: number, h: number, rank: string, suit: keyof typeof SUITS) {
  const s = SUITS[suit];
  g.fillStyle = s.color;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `900 54px ${FONT}`;
  g.fillText(rank, -w / 2 + 38, -h / 2 + 46);
  g.font = `900 40px ${FONT}`;
  g.fillText(s.glyph, -w / 2 + 38, -h / 2 + 90);
  g.save();
  g.rotate(Math.PI);
  g.font = `900 54px ${FONT}`;
  g.fillText(rank, -w / 2 + 38, -h / 2 + 46);
  g.font = `900 40px ${FONT}`;
  g.fillText(s.glyph, -w / 2 + 38, -h / 2 + 90);
  g.restore();
  g.font = `900 150px ${FONT}`;
  g.fillText(s.glyph, 0, 6);
}

/** The jester: a three-pointed hat with bells over a round face with a wide grin and a ruffled collar. */
function jester(g: CanvasRenderingContext2D, w: number, h: number) {
  // The card's backdrop.
  const bg = g.createLinearGradient(0, -h / 2, 0, h / 2);
  bg.addColorStop(0, '#7b2ff7');
  bg.addColorStop(1, '#f107a3');
  g.fillStyle = bg;
  g.beginPath();
  g.roundRect(-w / 2 + 14, -h / 2 + 14, w - 28, h - 28, 12);
  g.fill();
  g.save();
  g.translate(0, 26);
  g.scale(0.78, 0.78);
  // The collar.
  g.fillStyle = '#fffaf0';
  g.strokeStyle = INK;
  g.lineWidth = 4;
  for (let i = -3; i <= 3; i++) {
    g.beginPath();
    g.arc(i * 22, 112, 20, 0, Math.PI * 2);
    g.fill();
    g.stroke();
  }
  // The hat: three points, each with a bell.
  const points: [number, number, string][] = [
    [-92, -142, '#ffd166'],
    [0, -178, '#06d6a0'],
    [92, -142, '#ef476f'],
  ];
  for (const [x, y, c] of points) {
    g.fillStyle = c;
    g.beginPath();
    g.moveTo(-8 + x * 0.1, -34);
    g.quadraticCurveTo(x * 0.75, -110, x, y);
    g.quadraticCurveTo(x * 0.5 + 22, -80, 8 + x * 0.1, -34);
    g.closePath();
    g.fill();
    g.stroke();
    g.fillStyle = GOLD;
    g.beginPath();
    g.arc(x, y, 13, 0, Math.PI * 2);
    g.fill();
    g.stroke();
  }
  g.fillStyle = '#4361ee';
  g.beginPath();
  g.roundRect(-70, -50, 140, 32, 16);
  g.fill();
  g.stroke();
  // The face.
  g.fillStyle = '#ffe3c2';
  g.beginPath();
  g.ellipse(0, 30, 70, 78, 0, 0, Math.PI * 2);
  g.fill();
  g.stroke();
  g.fillStyle = INK;
  for (const sx of [-1, 1]) {
    g.beginPath();
    g.ellipse(sx * 26, 14, 8, 11, 0, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = '#ff8fa3';
  for (const sx of [-1, 1]) {
    g.beginPath();
    g.arc(sx * 46, 44, 12, 0, Math.PI * 2);
    g.fill();
  }
  g.beginPath();
  g.moveTo(-34, 48);
  g.quadraticCurveTo(0, 104, 34, 48);
  g.quadraticCurveTo(0, 62, -34, 48);
  g.fillStyle = '#c1121f';
  g.fill();
  g.stroke();
  g.restore();
  g.fillStyle = '#fffaf0';
  g.font = `900 34px ${FONT}`;
  g.textAlign = 'center';
  g.fillText('★', -w / 2 + 38, -h / 2 + 46);
}

/** The jester card on its own, for the poster on the back panel. */
export function posterTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 352;
  const g = c.getContext('2d')!;
  const bg = g.createLinearGradient(0, 0, 0, 352);
  bg.addColorStop(0, '#2d1b4e');
  bg.addColorStop(1, '#0b3d2c');
  g.fillStyle = bg;
  g.fillRect(0, 0, 256, 352);
  g.translate(128, 332);
  card(g, 210, 300, () => jester(g, 210, 300));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export interface IdleScreen {
  texture: THREE.CanvasTexture;
  /** Draws the pulse of the prompt at time `t` seconds; does nothing until the pulse has moved on a step. */
  tick(t: number): void;
}

/** The card table, ready to put on the monitor as a texture. */
export function idleScreen(): IdleScreen {
  const c = document.createElement('canvas');
  c.width = SCREEN_PX.w;
  c.height = SCREEN_PX.h;
  const g = c.getContext('2d')!;
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;

  // The table, drawn once: green felt with a darker rim, a lattice of diamonds and a gold line round it.
  const table = document.createElement('canvas');
  table.width = c.width;
  table.height = c.height;
  {
    const t = table.getContext('2d')!;
    const felt = t.createRadialGradient(640, 330, 60, 640, 360, 820);
    felt.addColorStop(0, '#1f8f5f');
    felt.addColorStop(1, '#0b3d2c');
    t.fillStyle = felt;
    t.fillRect(0, 0, c.width, c.height);
    t.strokeStyle = 'rgba(255,255,255,0.07)';
    t.lineWidth = 3;
    for (let i = -20; i < 40; i++) {
      t.beginPath();
      t.moveTo(i * 80, 0);
      t.lineTo(i * 80 + 720, 720);
      t.moveTo(i * 80 + 720, 0);
      t.lineTo(i * 80, 720);
      t.stroke();
    }
    t.strokeStyle = GOLD;
    t.globalAlpha = 0.85;
    t.lineWidth = 8;
    t.beginPath();
    t.roundRect(26, 26, c.width - 52, c.height - 52, 36);
    t.stroke();
    t.globalAlpha = 1;
    // The fan of cards.
    const fan: [number, number, () => void][] = [
      [-34, 0, () => {}],
      [-17, 0, () => {}],
      [0, 0, () => {}],
      [17, 0, () => {}],
      [34, 0, () => {}],
    ];
    const W = 210;
    const H = 300;
    const faces: ((g: CanvasRenderingContext2D) => void)[] = [
      (g) => pip(g, W, H, 'A', 'spade'),
      (g) => pip(g, W, H, 'K', 'heart'),
      (g) => jester(g, W, H),
      (g) => pip(g, W, H, 'Q', 'diamond'),
      (g) => pip(g, W, H, 'J', 'club'),
    ];
    fan.forEach(([deg], i) => {
      t.save();
      t.translate(640, 650);
      t.rotate((deg * Math.PI) / 180);
      t.translate(0, -120);
      card(t, W, H, () => faces[i](t));
      t.restore();
    });
    // The title, over the top of the fan.
    t.textAlign = 'center';
    t.textBaseline = 'middle';
    t.lineJoin = 'round';
    t.font = `900 132px ${FONT}`;
    t.strokeStyle = INK;
    t.lineWidth = 22;
    t.strokeText(tr("Balatro"), 640, 120);
    const gold = t.createLinearGradient(0, 60, 0, 180);
    gold.addColorStop(0, '#fff0b3');
    gold.addColorStop(1, '#ffb703');
    t.fillStyle = gold;
    t.fillText(tr("Balatro"), 640, 120);
    t.font = `800 36px ${FONT}`;
    t.fillStyle = 'rgba(255,255,255,0.8)';
    t.fillText('B A L A T R O', 640, 214);
  }

  let step = -1;
  const draw = (pulse: number) => {
    g.drawImage(table, 0, 0);
    // The prompt, J's key cap and what it does: a pill that breathes between two brightnesses.
    const a = 0.72 + 0.28 * pulse;
    g.save();
    g.globalAlpha = a;
    g.fillStyle = INK;
    g.beginPath();
    g.roundRect(352, 604, 576, 78, 39);
    g.fill();
    g.lineWidth = 5;
    g.strokeStyle = GOLD;
    g.stroke();
    g.fillStyle = GOLD;
    g.font = `900 40px ${FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    fillRuns(g, [{ key: 'J', dark: true }, { text: tr('Play a round') }], 640, 645, 536);
    g.restore();
    texture.needsUpdate = true;
  };
  draw(1);

  return {
    texture,
    tick(t) {
      // Eight steps a second is enough for a slow pulse.
      const next = Math.floor(t * 8);
      if (next === step) return;
      step = next;
      draw(0.5 + 0.5 * Math.sin(t * 2.6));
    },
  };
}
