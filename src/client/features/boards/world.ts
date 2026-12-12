import { tr, trf } from '../../i18n';
import * as THREE from 'three';
import type { GhIssue, GhPull, GhState, QueueState, QueueTask, ServiceInfo, WorkerInfo } from '../../../shared/protocol';
import { store, workerForPull } from '../../state';
import { SCENE_FONT } from '../../world/scene-type';
import { sceneText } from '../../world/scene-text';
import { fitWrap, wrapLines } from '../../world/scene-wrap';

export const NOTE_COLORS = ['#fff7b0', '#ffd6e0', '#caffbf', '#bde0fe', '#ffe5b4'];
export const PINS = ['#ef476f', '#118ab2', '#06d6a0', '#ffd166'];

/** Lines of `text` no wider than `maxW`, at most `maxLines`, Chinese broken by the character (see world/scene-wrap.ts). */
export function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number, maxLines: number): string[] {
  return wrapLines((s) => ctx.measureText(s).width, text, maxW, maxLines).lines;
}

/** What a note says: the title without its commit-style kind in front ("修复：", "fix:"), which every note would repeat. */
export const noteTitle = (title: string): string => title.replace(/^\s*(修复|新增|整理|重构|合并|中文化|格式化|文档|测试|fix|feat|chore|refactor|docs|test|style|perf)(\([^)]*\))?\s*[:：]\s*/i, '') || title;

/** A note as it was last drawn: its middle, size and tilt on the canvas. */
interface DrawnNote {
  number: number;
  x: number;
  y: number;
  w: number;
  h: number;
  tilt: number;
}

/** Renders a cork board with pinned sticky notes onto a canvas texture. */
export class BoardTexture {
  readonly texture: THREE.CanvasTexture;
  private canvas = document.createElement('canvas');
  private ctx: CanvasRenderingContext2D;
  private notes: DrawnNote[] = [];
  /** The note being reached for, drawn lifted off the cork (see lift). */
  private lifted: number | null = null;
  private last: [GhState<GhIssue> | GhState<GhPull>, Map<string, WorkerInfo> | undefined] | null = null;

  constructor(private kind: 'issues' | 'pulls') {
    this.canvas.width = 1200;
    this.canvas.height = 600;
    this.ctx = this.canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;
  }

  /** Whether any notes are up on the board. */
  get hasNotes(): boolean {
    return this.notes.length > 0;
  }

  /** The note at a point on the board's face (its uv), or undefined over bare cork. */
  noteAt(uv: THREE.Vector2): number | undefined {
    const px = uv.x * this.canvas.width;
    const py = (1 - uv.y) * this.canvas.height;
    // Topmost first: later notes are drawn over earlier ones.
    for (let i = this.notes.length - 1; i >= 0; i--) {
      const n = this.notes[i];
      // Into the note's own (tilted) frame.
      const dx = px - n.x;
      const dy = py - n.y;
      const c = Math.cos(-n.tilt);
      const s = Math.sin(-n.tilt);
      if (Math.abs(dx * c - dy * s) <= n.w / 2 && Math.abs(dx * s + dy * c) <= n.h / 2) return n.number;
    }
    return undefined;
  }

  /** Draws one note lifted off the cork, the one you're about to take (null for none). */
  lift(number: number | null) {
    if (number === this.lifted) return;
    this.lifted = number;
    if (this.last) this.render(...this.last);
  }

  /** `workers` lets PR notes name the desk they came from. */
  render(state: GhState<GhIssue> | GhState<GhPull>, workers?: Map<string, WorkerInfo>) {
    this.last = [state, workers];
    this.notes = [];
    const g = this.ctx;
    const W = this.canvas.width;
    const H = this.canvas.height;
    g.fillStyle = '#d8a86a';
    g.fillRect(0, 0, W, H);
    // cork speckles
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 1400; i++) {
      g.fillStyle = rnd() > 0.5 ? 'rgba(120,70,30,.18)' : 'rgba(255,240,210,.18)';
      g.fillRect(rnd() * W, rnd() * H, 3, 3);
    }
    const open = (state.items as (GhIssue | GhPull)[]).filter((i) => i.state === 'OPEN');
    if (!open.length) {
      this.texture.needsUpdate = true;
      return;
    }
    // Fewer notes -> bigger notes, so a quiet board is still readable from across the room.
    const n = Math.min(open.length, 15);
    const cols = n <= 2 ? n : n <= 4 ? 2 : n <= 6 ? 3 : n <= 8 ? 4 : 5;
    const rows = Math.min(3, Math.ceil(n / cols));
    const scale = Math.min(2, Math.max(1, 3 / Math.max(cols, rows * 1.3)));
    const nw = Math.min(208 * scale, (W - 40) / cols - 30);
    const nh = Math.min(164 * scale, (H - 40) / rows - 30);
    const gx = (W - cols * nw) / (cols + 1);
    const gy = (H - rows * nh) / (rows + 1);
    open.slice(0, cols * rows).forEach((it, i) => {
      const c = i % cols;
      const r = Math.floor(i / cols);
      const x = gx + c * (nw + gx);
      const y = gy + r * (nh + gy);
      const tilt = ((it.number * 37) % 7 - 3) * 0.012;
      this.notes.push({ number: it.number, x: x + nw / 2, y: y + nh / 2, w: nw, h: nh, tilt });
      const lifted = it.number === this.lifted;
      g.save();
      g.translate(x + nw / 2, y + nh / 2);
      g.rotate(tilt);
      // Lifted: a little bigger, with its shadow further off, as if it's coming away from the cork.
      if (lifted) g.scale(1.06, 1.06);
      g.fillStyle = lifted ? 'rgba(0,0,0,.32)' : 'rgba(0,0,0,.25)';
      g.fillRect(-nw / 2 + (lifted ? 12 : 5), -nh / 2 + (lifted ? 16 : 7), nw, nh);
      const draft = this.kind === 'pulls' && (it as GhPull).isDraft;
      g.fillStyle = draft ? '#e9ecef' : NOTE_COLORS[it.number % NOTE_COLORS.length];
      g.fillRect(-nw / 2, -nh / 2, nw, nh);
      if (lifted) {
        g.lineWidth = 6;
        g.strokeStyle = '#2b2d42';
        g.strokeRect(-nw / 2, -nh / 2, nw, nh);
      }
      g.fillStyle = '#2b2d42';
      const fs = Math.round(22 * Math.min(scale, nh / 164));
      const w = this.kind === 'pulls' && workers ? workerForPull(workers.values(), it as GhPull) : undefined;
      const footer = w ? fs * 1.3 : 0;
      g.font = `700 ${Math.round(fs * 1.35)}px ${SCENE_FONT}`;
      g.fillText(`#${it.number}`, -nw / 2 + 14, -nh / 2 + fs * 2);
      // The title fills the note: one size smaller before it is cut short with an ellipsis.
      const room = Math.max(2, Math.floor((nh - fs * 3 - footer) / (fs * 1.1)));
      const fit = fitWrap((px) => ((g.font = `700 ${px}px ${SCENE_FONT}`), (t: string) => g.measureText(t).width), noteTitle(it.title), nw - 28, room, fs, Math.round(fs * 0.82), 1);
      g.font = `700 ${fit.size}px ${SCENE_FONT}`;
      fit.lines.forEach((line, li) => g.fillText(line, -nw / 2 + 14, -nh / 2 + fs * 3.4 + li * fit.size * 1.1));
      if (w) {
        // A dot in the worker's color and its desk, so you can tell whose PR it is from across the room.
        const r = fs * 0.3;
        const y = nh / 2 - fs * 0.75;
        g.beginPath();
        g.arc(-nw / 2 + 14 + r, y, r, 0, Math.PI * 2);
        g.fillStyle = w.color;
        g.fill();
        g.lineWidth = 2;
        g.strokeStyle = '#2b2d42';
        g.stroke();
        g.fillStyle = '#5c5f73';
        g.font = `600 ${Math.round(fs * 0.78)}px ${SCENE_FONT}`;
        g.fillText(clip(g, `${w.name}\u2003${store.plan().byId.get(w.deskId)?.label ?? 'desk'}`, nw - 28 - r * 2 - 8), -nw / 2 + 14 + r * 2 + 8, y + fs * 0.28);
      }
      g.beginPath();
      g.arc(0, -nh / 2 + 10, 11, 0, Math.PI * 2);
      g.fillStyle = PINS[i % PINS.length];
      g.fill();
      g.lineWidth = 3;
      g.strokeStyle = '#2b2d42';
      g.stroke();
      g.restore();
    });
    if (open.length > cols * rows) {
      g.fillStyle = '#2b2d42';
      g.font = `600 26px ${SCENE_FONT}`;
      g.textAlign = 'right';
      g.fillText(trf("+{0} more", open.length - cols * rows), W - 20, H - 16);
      g.textAlign = 'left';
    }
    this.texture.needsUpdate = true;
  }
}

/** The services board: a chalkboard listing the web servers workers are running. */
export class ServicesBoardTexture {
  readonly texture: THREE.CanvasTexture;
  private canvas = document.createElement('canvas');
  private ctx: CanvasRenderingContext2D;
  private drawn = '';

  constructor() {
    this.canvas.width = 1200;
    this.canvas.height = 600;
    this.ctx = this.canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;
  }

  render(items: ServiceInfo[], workers: Map<string, WorkerInfo>) {
    const rows = items.map((s) => {
      const w = workers.get(s.workerId);
      // A herdr floor's server belongs to a project folder, not a worker: the line under it is the program and the worktree.
      const who = s.floor ? [s.title ? s.command : '', s.cwd] : [w?.name ?? tr("A worker"), w?.worktree?.branch];
      return { port: s.port, title: s.title || s.command, who: who.filter(Boolean).join('\u2003'), color: w?.color ?? '#8d99ae' };
    });
    // Worker updates stream in constantly; only redraw when what's shown changes.
    const key = JSON.stringify(rows);
    if (key === this.drawn) return;
    this.drawn = key;
    const g = this.ctx;
    const W = this.canvas.width;
    const H = this.canvas.height;
    g.fillStyle = '#23303b';
    g.fillRect(0, 0, W, H);
    // chalk smudges
    g.fillStyle = 'rgba(255,255,255,.025)';
    for (let i = 0; i < 18; i++) g.fillRect(((i * 997) % W) - 60, ((i * 613) % H) - 20, 260, 34);
    if (!rows.length) {
      g.textAlign = 'center';
      g.fillStyle = '#e9ecef';
      g.font = `700 52px ${SCENE_FONT}`;
      g.fillText(tr("No web servers running"), W / 2, H / 2);
      g.textAlign = 'left';
      this.texture.needsUpdate = true;
      return;
    }
    const shown = rows.slice(0, 5);
    const rowH = Math.min(140, (H - 40) / shown.length);
    const fs = Math.round(rowH * 0.36);
    shown.forEach((r, i) => {
      const y = 20 + i * rowH;
      g.fillStyle = 'rgba(255,255,255,.06)';
      g.fillRect(24, y + 6, W - 48, rowH - 12);
      g.beginPath();
      g.arc(70, y + rowH / 2, fs * 0.42, 0, Math.PI * 2);
      g.fillStyle = r.color;
      g.fill();
      g.lineWidth = 4;
      g.strokeStyle = '#e9ecef';
      g.stroke();
      g.fillStyle = '#ffd166';
      g.font = `700 ${fs}px ui-monospace, Menlo, monospace`;
      g.textAlign = 'right';
      g.fillText(`:${r.port}`, W - 50, y + rowH / 2 + fs * 0.35);
      g.textAlign = 'left';
      const textW = W - 120 - 50 - g.measureText(`:${r.port}`).width - 30;
      g.fillStyle = '#f8f9fa';
      g.font = `600 ${fs}px ${SCENE_FONT}`;
      g.fillText(clip(g, r.title, textW), 110, y + rowH / 2 - fs * 0.08);
      g.fillStyle = 'rgba(233,236,239,.65)';
      g.font = `700 ${Math.round(fs * 0.62)}px ${SCENE_FONT}`;
      g.fillText(clip(g, r.who, textW), 110, y + rowH / 2 + fs * 0.72);
    });
    if (rows.length > shown.length) {
      g.fillStyle = '#e9ecef';
      g.font = `600 26px ${SCENE_FONT}`;
      g.textAlign = 'right';
      g.fillText(trf("+{0} more", rows.length - shown.length), W - 24, H - 10);
      g.textAlign = 'left';
    }
    this.texture.needsUpdate = true;
  }
}

/** The task queue: a whiteboard with what's waiting, who is on what, and the PRs that came out of it. */
export class QueueBoardTexture {
  readonly texture: THREE.CanvasTexture;
  private canvas = document.createElement('canvas');
  private ctx: CanvasRenderingContext2D;
  private drawn = '';

  constructor() {
    this.canvas.width = 1200;
    this.canvas.height = 600;
    this.ctx = this.canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;
  }

  render(state: QueueState, workers: Map<string, WorkerInfo>) {
    const name = (t: QueueTask) => (t.issue !== undefined ? `#${t.issue}  ${t.title.replace(new RegExp(`^#${t.issue}\\s*`), '')}` : t.title);
    const running = state.tasks.filter((t) => t.status === 'running');
    const queued = state.tasks.filter((t) => t.status === 'queued');
    const done = state.tasks.filter((t) => t.status === 'done').slice(-3).reverse();
    const rows = [
      ...running.map((t) => {
        const w = t.workerId ? workers.get(t.workerId) : undefined;
        const st = { starting: 'starting', idle: 'ready', working: 'working', needs_input: tr("needs input ✋"), done: 'done', exited: 'stopped', offline: 'asleep' }[w?.status ?? 'working'];
        return { icon: '🤖', text: name(t), side: `${t.workerName ?? tr("a worker")}\u2003${st}`, color: '#1e8f4e' };
      }),
      ...queued.map((t, i) => ({ icon: '⏳', text: name(t), side: i === 0 ? tr("up next") : `${i + 1}${['th', 'st', 'nd', 'rd'][i + 1 <= 3 ? i + 1 : 0]} in line`, color: '#2b2d42' })),
      ...done.map((t) => ({
        icon: t.outcome === 'done' ? '✅' : '⚠️',
        text: name(t),
        side: t.pr ? `PR #${t.pr.number}${t.pr.state === 'MERGED' ? tr(" · merged") : ''}` : t.outcome === 'done' ? 'done' : t.outcome === 'failed' ? tr("didn't start") : t.outcome === 'killed' ? tr("sent home") : 'stopped',
        color: '#8a8f98',
      })),
    ];
    const summary = state.maxWorkers === 0 ? tr('Paused') : `${trf('Working {0}', running.length)}\u2003${trf('Queued {0}', queued.length)}`;
    const key = JSON.stringify([rows, summary]);
    if (key === this.drawn) return;
    this.drawn = key;
    const g = this.ctx;
    const W = this.canvas.width;
    const H = this.canvas.height;
    g.fillStyle = '#f7f9fb';
    g.fillRect(0, 0, W, H);
    // A faint sheen and the marker tray along the bottom edge.
    const sheen = g.createLinearGradient(0, 0, W, H);
    sheen.addColorStop(0, 'rgba(255,255,255,.6)');
    sheen.addColorStop(1, 'rgba(200,210,220,.25)');
    g.fillStyle = sheen;
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#c9d1d9';
    g.fillRect(0, H - 22, W, 22);
    ['#e63946', '#1f5fbf', '#1e8f4e', '#2b2d42'].forEach((c, i) => {
      g.fillStyle = c;
      g.fillRect(W - 300 + i * 62, H - 30, 48, 14);
    });
    const font = SCENE_FONT;
    g.textBaseline = 'alphabetic';
    g.textAlign = 'left';
    g.fillStyle = '#1f5fbf';
    g.font = `700 52px ${font}`;
    g.fillText(tr("Task queue"), 40, 76);
    // A hand-drawn underline.
    g.strokeStyle = '#1f5fbf';
    g.lineWidth = 5;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(42, 92);
    g.quadraticCurveTo(160, 84, 318, 94);
    g.stroke();
    if (!rows.length) {
      this.texture.needsUpdate = true;
      return;
    }
    g.textAlign = 'right';
    g.fillStyle = '#6b7280';
    g.font = `700 26px ${font}`;
    g.fillText(summary, W - 40, 72);
    g.textAlign = 'left';
    const shown = rows.slice(0, 7);
    const rowH = Math.min(62, (H - 150) / shown.length);
    const fs = Math.round(rowH * 0.5);
    shown.forEach((r, i) => {
      const y = 128 + i * rowH + fs;
      g.fillStyle = r.color;
      g.font = `600 ${fs}px ${font}`;
      sceneText(g, r.icon, 44, y);
      g.textAlign = 'right';
      g.font = `700 ${Math.round(fs * 0.78)}px ${font}`;
      const sideW = g.measureText(r.side).width;
      g.fillText(r.side, W - 44, y);
      g.textAlign = 'left';
      g.font = `600 ${fs}px ${font}`;
      g.fillText(clip(g, r.text, W - 44 - sideW - 30 - 110), 110, y);
      if (r.color === '#8a8f98') {
        g.strokeStyle = 'rgba(138,143,152,.7)';
        g.lineWidth = 3;
        g.beginPath();
        g.moveTo(110, y - fs * 0.32);
        g.lineTo(110 + Math.min(g.measureText(clip(g, r.text, W - 44 - sideW - 30 - 110)).width, W - 44 - sideW - 30 - 110), y - fs * 0.36);
        g.stroke();
      }
    });
    if (rows.length > shown.length) {
      g.fillStyle = '#6b7280';
      g.font = `600 24px ${font}`;
      g.textAlign = 'right';
      g.fillText(trf("+{0} more", rows.length - shown.length), W - 44, H - 34);
      g.textAlign = 'left';
    }
    this.texture.needsUpdate = true;
  }
}

function clip(g: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (g.measureText(text).width <= maxW) return text;
  let s = text;
  while (s.length > 1 && g.measureText(`${s}…`).width > maxW) s = s.slice(0, -1);
  return `${s}…`;
}
