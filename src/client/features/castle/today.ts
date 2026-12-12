/**
 * A castle's board of the day (its 今日任务 board, the task queue's on other maps): on the boss's own office
 * it shows his three things for today in a hand on the whiteboard, a box before each, ticked and struck
 * through once done, and E ticks the one you're pointing at off or back on (server/herdr/castle-today.ts).
 * Without a list for the office (store.today null: the public office, or a visitor) it stays the queue board.
 */
import * as THREE from 'three';
import type { TodayList } from '../../../shared/castle';
import type { Ctx } from '../../core/context';
import { aside, hintTitle, key, onE } from '../../core/hint';
import { tr } from '../../i18n';
import { store } from '../../state';
import type { Interactable } from '../../world/types';
import { SCENE_FONT } from '../../world/scene-type';

// The kind of thing you can use that this defines (see InteractKinds in world/types.ts).
declare module '../../world/types' {
  interface InteractKinds {
    today: true;
  }
}

const W = 1200;
const H = 600;
const TOP = 40;
const ROW = (H - TOP - 50) / 3;
const BOX = 54;
const TEXT_X = 60 + BOX + 34;
const HAND = `'Hannotate SC', 'HanziPen SC', 'Kaiti SC', STKaiti, KaiTi, ${SCENE_FONT}`;

/** Splits `text` into lines no wider than `width` in the font `g` has. */
function wrap(g: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const ch of text) {
    if (line && g.measureText(line + ch).width > width) {
      lines.push(line);
      line = ch.trim() ? ch : '';
    } else line += ch;
  }
  if (line) lines.push(line);
  return lines;
}

class TodayBoardTexture {
  readonly texture: THREE.CanvasTexture;
  private canvas = document.createElement('canvas');
  private g: CanvasRenderingContext2D;
  private drawn = '';

  constructor() {
    this.canvas.width = W;
    this.canvas.height = H;
    this.g = this.canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;
  }

  /** The item drawn where `uv` is on the board, if any. */
  lineAt(uv: THREE.Vector2, count: number): number | undefined {
    const i = Math.floor(((1 - uv.y) * H - TOP) / ROW);
    return i >= 0 && i < count ? i : undefined;
  }

  render(list: TodayList) {
    const k = JSON.stringify(list.items);
    if (k === this.drawn) return;
    this.drawn = k;
    const g = this.g;
    g.fillStyle = '#f7f9fb';
    g.fillRect(0, 0, W, H);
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
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.textBaseline = 'middle';
    const items = list.items ?? [];
    if (!items.length) {
      g.textAlign = 'center';
      g.fillStyle = '#6b7280';
      g.font = `600 64px ${HAND}`;
      g.fillText(tr('Nothing planned today'), W / 2, H / 2 - 10);
      this.texture.needsUpdate = true;
      return;
    }
    g.textAlign = 'left';
    items.forEach((item, i) => {
      const mid = TOP + ROW * i + ROW / 2;
      // A hand-drawn box: four strokes that don't quite meet.
      const x0 = 60;
      const y0 = mid - BOX / 2;
      g.strokeStyle = '#2b2d42';
      g.lineWidth = 5;
      g.beginPath();
      g.moveTo(x0 + 2, y0);
      g.lineTo(x0 + BOX, y0 + 2);
      g.lineTo(x0 + BOX - 1, y0 + BOX);
      g.lineTo(x0, y0 + BOX - 2);
      g.closePath();
      g.stroke();
      // The text, as big as fits in its row, in up to three lines.
      let size = 54;
      let lines: string[] = [];
      for (; size >= 30; size -= 4) {
        g.font = `600 ${size}px ${HAND}`;
        lines = wrap(g, item.text, W - TEXT_X - 50);
        if (lines.length * size * 1.18 <= ROW - 8) break;
      }
      const lh = size * 1.18;
      g.fillStyle = item.done ? '#8a8f98' : '#1f3d7a';
      lines.forEach((line, j) => {
        const y = mid - ((lines.length - 1) * lh) / 2 + j * lh;
        g.fillText(line, TEXT_X, y);
        if (item.done) {
          // Struck through, one wobbly stroke a line.
          const w = g.measureText(line).width;
          g.strokeStyle = '#4b5563';
          g.lineWidth = 4;
          g.beginPath();
          g.moveTo(TEXT_X - 6, y + 2);
          g.quadraticCurveTo(TEXT_X + w / 2, y - 3, TEXT_X + w + 6, y + 1);
          g.stroke();
        }
      });
      if (item.done) {
        g.strokeStyle = '#1e8f4e';
        g.lineWidth = 9;
        g.beginPath();
        g.moveTo(x0 + 8, mid);
        g.lineTo(x0 + BOX / 2 - 2, mid + BOX / 2 - 6);
        g.lineTo(x0 + BOX + 14, y0 - 16);
        g.stroke();
      }
    });
    this.texture.needsUpdate = true;
  }
}

export function todayBoard(ctx: Ctx) {
  const tex = new TodayBoardTexture();
  /** The texture each board had before this put the list up, to put back. */
  const before = new WeakMap<THREE.Mesh, THREE.Texture | null>();

  /** The board of the day in the world you're in: a castle's, and only with a list. */
  const board = (): THREE.Mesh | null => (!ctx.inOffice() && ctx.plan().style === 'castle' ? ctx.world().boardMeshes.queue : null);

  function apply() {
    const mesh = ctx.world().boardMeshes.queue;
    const mat = mesh.material as THREE.MeshBasicMaterial;
    const it = mesh.parent?.userData.interact as Interactable | undefined;
    const on = !!store.today && board() === mesh;
    // Its sign says 今日任务 while it holds the list, as the hint does (world/castle/boards.ts), and what it holds otherwise.
    for (const own of mesh.parent?.children ?? []) {
      const instead = own.userData.instead as THREE.Object3D | undefined;
      if (!instead) continue;
      own.visible = on;
      instead.visible = !on;
    }
    if (on) {
      tex.render(store.today!);
      if (mat.map !== tex.texture) {
        before.set(mesh, mat.map);
        mat.map = tex.texture;
        mat.needsUpdate = true;
      }
      if (it?.kind === 'queue') it.kind = 'today';
    } else {
      if (mat.map === tex.texture) {
        mat.map = before.get(mesh) ?? null;
        mat.needsUpdate = true;
      }
      if (it?.kind === 'today') it.kind = 'queue';
    }
  }
  store.on('today', apply);
  store.on('map', apply);

  // Which line you're pointing at: the crosshair's in first person, the mouse's in third.
  const raycaster = new THREE.Raycaster();
  let mouse: THREE.Vector2 | null = null;
  const canvas = ctx.renderer.domElement;
  canvas.addEventListener('pointermove', (e) => {
    const r = canvas.getBoundingClientRect();
    (mouse ??= new THREE.Vector2()).set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  });
  canvas.addEventListener('pointerleave', () => (mouse = null));

  /** The item you're pointing at, else the first one not done yet (else the first). */
  function aimed(): number | undefined {
    const items = store.today?.items;
    const mesh = board();
    if (!items?.length || !mesh) return undefined;
    raycaster.setFromCamera(ctx.player.view === 'first' || !mouse ? new THREE.Vector2(0, 0) : mouse, ctx.camera);
    const hit = raycaster.intersectObject(mesh, false)[0];
    const at = hit?.uv ? tex.lineAt(hit.uv, items.length) : undefined;
    if (at !== undefined) return at;
    const open = items.findIndex((i) => !i.done);
    return open >= 0 ? open : 0;
  }

  ctx.interactions.define('today', {
    reach: 9,
    hint: () => {
      const items = store.today?.items;
      const i = aimed();
      if (!items?.length || i === undefined) return { k: 'today|none', parts: [hintTitle(tr('📋 Orders of the day'))] };
      const item = items[i];
      return { k: `today|${i}|${item.done}|${item.text}`, parts: [hintTitle(tr('📋 Orders of the day')), aside(item.text), key('E', tr(item.done ? 'Uncheck' : 'Check off'))] };
    },
    use: onE(() => {
      const i = aimed();
      if (i !== undefined) ctx.net.send({ t: 'castle.today.toggle', index: i });
    }),
  });
}
