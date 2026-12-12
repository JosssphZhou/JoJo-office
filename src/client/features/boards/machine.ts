import { tr, trf } from '../../i18n';
import * as THREE from 'three';
import type { MachineState } from '../../../shared/protocol';
import { officeFull } from '../../../shared/machine';
import { SCENE, sceneFont, sceneText, sceneWidth } from '../../world/scene-text';
import { SCENE_WEIGHT } from '../../world/scene-type';

/** A gauge's colors: green while there's room, sun yellow when it's getting full, red from where hiring gets a warning (server/machine.ts's 90). */
export function loadTone(pct: number): { fill: string; edge: string } {
  return pct >= 90 ? { fill: SCENE.berry, edge: SCENE.danger } : pct >= 70 ? { fill: SCENE.sun, edge: SCENE.warning } : { fill: SCENE.leaf, edge: SCENE.success };
}

/** Memory in use of all of it, in whole GB under a tenth only for a small machine: "19/36 GB". */
export function memText(used: number, total: number): string {
  const gb = (b: number) => b / 2 ** 30;
  const n = (b: number) => (gb(total) < 10 ? gb(b).toFixed(1).replace(/\.0$/, '') : String(Math.round(gb(b))));
  return `${n(used)}/${n(total)} GB`;
}

/** Canvas pixels: the screen's own shape (MACHINE_MONITOR is 2.3 × 1.3 m), 600 a meter so it reads from across the room. */
const W = 1380;
const H = 780;
/** The cocoa outline round the screen and its cards, as thick as the HUD's 3px panel line looks at this size. */
const LINE = 8;
const PAD = 40;

/**
 * The machine monitor on the west wall, in the HUD's game look: cream paper in a cocoa outline, a wood tab for its
 * name, and the CPU and memory as segmented bars that go yellow when busy and red when full, with the last few
 * minutes as a row of blocks under each. The workers against the limit, one block each, only while there is one.
 */
export class MachineTexture {
  readonly texture: THREE.CanvasTexture;
  private canvas = document.createElement('canvas');
  private ctx: CanvasRenderingContext2D;
  private drawn = '';

  constructor() {
    this.canvas.width = W;
    this.canvas.height = H;
    this.ctx = this.canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;
  }

  render(s: MachineState) {
    const key = JSON.stringify(s);
    if (key === this.drawn) return;
    this.drawn = key;
    const g = this.ctx;
    g.textBaseline = 'alphabetic';
    g.lineJoin = 'round';
    g.fillStyle = SCENE.surface;
    g.fillRect(0, 0, W, H);
    g.strokeStyle = SCENE.cocoa;
    g.lineWidth = LINE * 2;
    g.strokeRect(0, 0, W, H);

    // The name on a wood tab, and a status word only when hiring another worker would strain the machine.
    g.font = sceneFont(SCENE_WEIGHT.title, 52);
    const name = tr("🖥️ This machine");
    const nw = sceneWidth(g, name);
    plate(g, PAD, 30, nw + 64, 88, 22, SCENE.wood, SCENE.cocoa);
    g.fillStyle = '#ffffff';
    g.textAlign = 'left';
    sceneText(g, name, PAD + 32, 92);
    const full = officeFull(s);
    const status = !s.memTotal ? undefined : s.pressure ? { text: tr("⚠️ Under pressure"), fill: SCENE.berry, ink: '#ffffff' } : full ? { text: tr("🚫 Office full"), fill: SCENE.sun, ink: SCENE.cocoa } : undefined;
    if (status) {
      g.font = sceneFont(SCENE_WEIGHT.title, 44);
      const sw = sceneWidth(g, status.text) + 56;
      plate(g, W - PAD - sw, 36, sw, 76, 38, status.fill, SCENE.cocoa);
      g.fillStyle = status.ink;
      g.textAlign = 'center';
      sceneText(g, status.text, W - PAD - sw / 2, 89);
    }

    const memPct = s.memTotal ? Math.round((s.memUsed / s.memTotal) * 100) : 0;
    const cpu = { name: 'CPU', pct: s.cpu, value: s.memTotal ? `${s.cpu}%` : '…', history: s.history.map(([c]) => c) };
    const mem = { name: tr("Memory"), pct: memPct, value: s.memTotal ? memText(s.memUsed, s.memTotal) : '…', history: s.history.map(([, m]) => m) };
    const footer = s.limit !== undefined;
    const top = 150;
    const bottom = footer ? H - 120 : H - PAD;
    const h = (bottom - top - 28) / 2;
    this.bar(PAD, top, W - PAD * 2, h, cpu);
    this.bar(PAD, top + h + 28, W - PAD * 2, h, mem);
    if (footer) this.workers(s, H - 92, full);
    this.texture.needsUpdate = true;
  }

  /** One row: its name and number over a bar of twenty segments, the last few minutes in blocks under it. */
  private bar(x: number, y: number, w: number, h: number, m: Gauge) {
    const g = this.ctx;
    plate(g, x, y, w, h, 28, SCENE.paper, SCENE.cocoa);
    g.fillStyle = SCENE.cocoa;
    g.font = sceneFont(SCENE_WEIGHT.title, 54);
    g.textAlign = 'left';
    sceneText(g, m.name, x + 32, y + 70);
    g.font = sceneFont(SCENE_WEIGHT.title, 62);
    g.textAlign = 'right';
    sceneText(g, m.value, x + w - 32, y + 72);
    const tone = loadTone(m.pct);
    const bx = x + 28;
    const bw = w - 56;
    const by = y + 96;
    const bh = 66;
    segments(g, bx, by, bw, bh, 20, m.pct, tone);
    blocks(g, bx, by + bh + 16, bw, y + h - 22 - (by + bh + 16), m.history, 40);
  }

  /** The workers against the limit: how many of how many, then a block for each seat, filled while taken. */
  private workers(s: MachineState, y: number, full: boolean) {
    const g = this.ctx;
    const label = trf("👷 {0} of {1} workers", s.workers, s.limit);
    g.font = sceneFont(SCENE_WEIGHT.title, 46);
    g.fillStyle = SCENE.cocoa;
    g.textAlign = 'left';
    sceneText(g, label, PAD + 8, y + 50);
    const x0 = PAD + 8 + sceneWidth(g, label) + 30;
    const seats = Math.max(s.limit!, s.workers);
    const pip = Math.min(56, (W - PAD - x0) / seats);
    for (let i = 0; i < seats; i++) {
      const fill = i >= s.limit! ? SCENE.berry : i < s.workers ? (full ? SCENE.sun : SCENE.leaf) : SCENE.sunken;
      plate(g, x0 + i * pip, y + 6, Math.max(4, pip - 10), 52, Math.min(12, pip / 3), fill, SCENE.cocoa, Math.min(5, pip / 6));
    }
  }
}

interface Gauge {
  name: string;
  pct: number;
  value: string;
  history: number[];
}

/** A card the way the HUD draws one: `fill` in a cocoa outline `line` wide, on a solid step of cocoa under it. */
function plate(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, fill: string, edge: string, line = 6) {
  g.fillStyle = edge;
  g.beginPath();
  g.roundRect(x, y + line, w, h, r);
  g.fill();
  g.fillStyle = fill;
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  g.fill();
  g.strokeStyle = edge;
  g.lineWidth = line;
  g.beginPath();
  g.roundRect(x + line / 2, y + line / 2, w - line, h - line, Math.max(2, r - line / 2));
  g.stroke();
}

/** A bar of `n` segments in a sunken track, as many lit as `pct` reaches, each with the darker band under it a key cap has. */
function segments(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, n: number, pct: number, tone: { fill: string; edge: string }) {
  g.fillStyle = SCENE.sunken;
  g.strokeStyle = SCENE.cocoa;
  g.lineWidth = 6;
  g.beginPath();
  g.roundRect(x, y, w, h, 18);
  g.fill();
  g.stroke();
  const gap = 7;
  const inset = 11;
  const sw = (w - inset * 2 - gap * (n - 1)) / n;
  const lit = Math.round((Math.max(0, Math.min(100, pct)) / 100) * n);
  for (let i = 0; i < lit; i++) {
    const sx = x + inset + i * (sw + gap);
    g.fillStyle = tone.edge;
    g.beginPath();
    g.roundRect(sx, y + inset, sw, h - inset * 2, 8);
    g.fill();
    g.fillStyle = tone.fill;
    g.beginPath();
    g.roundRect(sx, y + inset, sw, h - inset * 2 - 9, 8);
    g.fill();
  }
}

/** The last few minutes as `cols` blocks, oldest on the left, each as high and as colored as the busiest reading it covers. */
function blocks(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, history: number[], cols: number) {
  if (h < 12 || history.length < 2) return;
  const gap = 5;
  const bw = (w - gap * (cols - 1)) / cols;
  for (let i = 0; i < cols; i++) {
    const from = Math.floor((i * history.length) / cols);
    const to = Math.max(from + 1, Math.floor(((i + 1) * history.length) / cols));
    const p = Math.max(0, Math.min(100, Math.max(...history.slice(from, to))));
    const bh = Math.max(6, (p / 100) * h);
    g.fillStyle = loadTone(p).fill;
    g.beginPath();
    g.roundRect(x + i * (bw + gap), y + h - bh, bw, bh, Math.min(5, bw / 3));
    g.fill();
  }
  g.strokeStyle = SCENE.cocoa;
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(x - 4, y + h + 2);
  g.lineTo(x + w + 4, y + h + 2);
  g.stroke();
}
