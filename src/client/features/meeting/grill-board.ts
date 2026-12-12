// What is drawn on the meeting room's board and the panel by its door while the office watches herdr
// (see grill.ts): the grilling panes at its table, each by its topic, and whether it's still going or
// its spec is final. The same quiet surfaces as the review desk's screen (room-board.ts).
import * as THREE from 'three';
import { tr } from '../../i18n';
import type { Grill } from '../../../shared/grill-room';
import { FONT, HAIR, INK, MUTED, PAPER, TONES, canvasTexture, chip, line, lines } from './room-board';
import { elapsed, type Tone } from './room-logic';

const status = (g: Grill): { text: string; tone: Tone } => (g.done ? { text: tr('Final'), tone: 'success' } : { text: tr('Grilling'), tone: 'info' });
/** What is said under a topic: that the boss is in it, and for how long it has gone on. */
const meta = (g: Grill, now: number): string => [g.boss && !g.done ? tr('Boss here') : '', elapsed(now - g.since)].filter(Boolean).join(' ');

/** The board on the meeting room's back wall. */
export class GrillBoardTexture {
  readonly texture: THREE.CanvasTexture;
  private canvas: HTMLCanvasElement;
  private g: CanvasRenderingContext2D;

  constructor() {
    const c = canvasTexture(1800, 600);
    this.canvas = c.canvas;
    this.g = c.g;
    this.texture = c.texture;
  }

  render(grills: readonly Grill[], now = Date.now()) {
    const { g } = this;
    const W = this.canvas.width;
    const H = this.canvas.height;
    const pad = 96;
    g.fillStyle = PAPER;
    g.fillRect(0, 0, W, H);
    g.textAlign = 'left';
    g.textBaseline = 'alphabetic';
    if (!grills.length) {
      g.textAlign = 'center';
      g.fillStyle = INK;
      g.font = `600 112px ${FONT}`;
      g.fillText(tr('Meeting room'), W / 2, H / 2 + 6);
      g.fillStyle = MUTED;
      g.font = `400 48px ${FONT}`;
      g.fillText(tr('Free'), W / 2, H / 2 + 88);
      g.textAlign = 'left';
    } else if (grills.length === 1) {
      const one = grills[0];
      const st = status(one);
      g.font = `500 64px ${FONT}`;
      g.fillStyle = MUTED;
      g.fillText(tr('Meeting room'), pad, 130);
      g.font = `600 64px ${FONT}`;
      const cw = g.measureText(st.text).width + 64 * 1.3;
      chip(g, W - pad - cw, 72, st.text, st.tone, 64);
      g.font = `600 136px ${FONT}`;
      g.fillStyle = INK;
      const title = lines(g, one.topic, W - pad * 2, 2);
      let y = title.length > 1 ? 286 : 336;
      for (const l of title) {
        g.fillText(l, pad, y);
        y += 150;
      }
      g.font = `400 64px ${FONT}`;
      g.fillStyle = MUTED;
      g.fillText(meta(one, now), pad, H - 64);
    } else {
      g.font = `500 56px ${FONT}`;
      g.fillStyle = MUTED;
      g.fillText(tr('Meeting room'), pad, 112);
      const shown = grills.slice(0, 3);
      const rowH = (H - 170) / shown.length;
      shown.forEach((one, i) => {
        const top = 150 + i * rowH;
        if (i) {
          g.fillStyle = HAIR;
          g.fillRect(pad, top, W - pad * 2, 3);
        }
        const st = status(one);
        g.font = `600 56px ${FONT}`;
        const cw = g.measureText(st.text).width + 56 * 1.3;
        chip(g, W - pad - cw, top + rowH / 2 - 46, st.text, st.tone, 56);
        g.font = `600 ${shown.length > 2 ? 72 : 92}px ${FONT}`;
        g.fillStyle = INK;
        g.fillText(line(g, one.topic, W - pad * 2 - cw - 60), pad, top + rowH / 2 + (shown.length > 2 ? 26 : 32));
      });
    }
    this.texture.needsUpdate = true;
  }
}

/** The panel on the glass by the meeting room's door: taken or free at a glance, then what about. */
export class GrillSignTexture {
  readonly texture: THREE.CanvasTexture;
  private canvas: HTMLCanvasElement;
  private g: CanvasRenderingContext2D;

  constructor() {
    const c = canvasTexture(600, 960);
    this.canvas = c.canvas;
    this.g = c.g;
    this.texture = c.texture;
  }

  render(grills: readonly Grill[], now = Date.now()) {
    const { g } = this;
    const W = this.canvas.width;
    const H = this.canvas.height;
    const pad = 40;
    g.textAlign = 'left';
    g.textBaseline = 'alphabetic';
    g.fillStyle = '#18181c';
    g.fillRect(0, 0, W, H);
    const going = grills.some((x) => !x.done);
    const strip = !grills.length ? { text: tr('Free'), color: '#3a3a41' } : going ? { text: tr('Grilling'), color: '#2f6fe4' } : { text: tr('Final'), color: '#23976c' };
    g.fillStyle = strip.color;
    g.fillRect(0, 0, W, 112);
    g.fillStyle = '#ffffff';
    g.font = `600 50px ${FONT}`;
    g.fillText(strip.text, pad, 74);
    let y = 166;
    g.font = `500 28px ${FONT}`;
    g.fillStyle = '#8d8d96';
    g.fillText(tr('Meeting room'), pad, y);
    y += 70;
    for (const one of grills.slice(0, 3)) {
      g.font = `600 46px ${FONT}`;
      g.fillStyle = '#ffffff';
      for (const l of lines(g, one.topic, W - pad * 2, 2)) {
        g.fillText(l, pad, y);
        y += 58;
      }
      g.font = `400 28px ${FONT}`;
      g.fillStyle = one.done ? TONES.success.bg : '#9d9da6';
      g.fillText(line(g, [status(one).text, meta(one, now)].join(' '), W - pad * 2), pad, y);
      y += 84;
      if (y > H - 120) break;
    }
    this.texture.needsUpdate = true;
  }
}
