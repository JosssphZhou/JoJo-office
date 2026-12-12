import * as THREE from 'three';
import type { Look } from '../../../shared/avatar';
import type { Theme } from '../../../shared/protocol';
import { Person } from '../../world/character';
import { crownIfKing } from '../../world/character/person-king';
import type { WearCategory, WearEntry } from '../../world/character/wear-catalog';
import { loadModel, paintModel, palette } from '../../world/models';
import { categoryOf, pick, plain } from './looks';

// The pictures on the dressing room's tiles, drawn live. A suit, a hat, glasses or something on the back is
// on a little you, posed and framed for its tab (a whole suit head to toe, a hat on your head, glasses on
// your face, a cape from behind); something to hold is on its own, filling the picture, as a cup in a fist
// would be lost at that size. Lit as your first-person hands are. The office's own renderer draws it into
// a small target off screen, a tile at a time between frames, and it's copied onto the tile's canvas; what
// has been drawn is kept, so the window opens with it next time.

/** How many pixels across a picture is drawn (a tile shows it at 64, so two device pixels to one, and some over). */
const SIZE = 160;

/** The tabs whose pictures are of you: the hand's are of the thing on its own (HELD). */
type OnYou = Exclude<WearCategory, 'hand'>;

/**
 * Where each tab's pictures look at the little you: the height in the middle, how far off, from which side
 * (0 is straight on, π from behind) and how far above.
 */
const FRAMES: Record<OnYou, { y: number; dist: number; yaw: number; pitch: number }> = {
  suit: { y: 1.05, dist: 3.8, yaw: 0.42, pitch: 0.08 },
  robe: { y: 1.05, dist: 3.8, yaw: 0.42, pitch: 0.08 },
  head: { y: 1.62, dist: 2.6, yaw: 0.5, pitch: 0.16 },
  face: { y: 1.38, dist: 1.85, yaw: 0.3, pitch: 0.04 },
  back: { y: 1.0, dist: 3.6, yaw: Math.PI - 0.62, pitch: 0.14 },
};

/** Something to hold, on its own: seen from this far round and this far above, filling this much of the picture. */
const HELD = { yaw: 0.65, pitch: 0.3, fill: 0.86 };

/** Who the pictures are of: your look as it was before the dressing room, your name and color, the name the office crowns, and the holiday the building is dressed for. */
export interface You {
  look: Look;
  name: string;
  color: string;
  king: string;
  theme: Theme | null;
}

/**
 * A picture to draw: of you with the thing on (the look with it on, the tab that frames it, the name whose
 * robes it wears, if any, and the holiday's costume, which you have on with nothing from the wardrobe), or of
 * the thing on its own.
 */
type Job = { key: string; canvases: HTMLCanvasElement[]; model?: Promise<unknown> } & ({ look: Look; tab: OnYou; crowned: string; theme: Theme | null } | { held: WearEntry });

/** Each animation frame, once. */
const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

/** `entry`'s piece, as person-wear.ts makes it: a copy of its model, or one made in code, painted, turned as it's held. */
async function make(entry: WearEntry): Promise<THREE.Object3D> {
  const piece = entry.model ? (await loadModel(entry.model)).scene : entry.build?.();
  if (!piece) throw new Error(`${entry.id} has neither a model nor a build`);
  if (entry.paint) paintModel(piece, palette(entry.paint));
  if (entry.fit?.rotation) piece.rotation.set(...entry.fit.rotation);
  if (entry.fit?.scale) piece.scale.multiplyScalar(entry.fit.scale);
  return piece;
}

export class TileArt {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(30, 1, 0.05, 20);
  private readonly target = new THREE.WebGLRenderTarget(SIZE, SIZE);
  private readonly pixels = new Uint8Array(SIZE * SIZE * 4);
  private person: Person | null = null;
  /** What has been drawn, by key. */
  private readonly drawn = new Map<string, ImageData>();
  private readonly queue: Job[] = [];
  private working = false;

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    this.target.texture.colorSpace = THREE.SRGBColorSpace;
    const sun = new THREE.DirectionalLight('#fff1d6', 2);
    sun.position.set(-0.6, 1.4, 0.9);
    this.scene.add(new THREE.HemisphereLight('#fff5e6', '#c9a27a', 1.5), new THREE.AmbientLight('#ffffff', 0.5), sun);
  }

  /**
   * A canvas with `item`'s picture on it, as it would look on you: drawn now if it has been before, or as soon
   * as its turn comes. The robes in the picture are on whoever the office crowns.
   */
  canvas(item: WearEntry, you: You): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SIZE;
    const tab = categoryOf(item);
    const base = plain(you.look);
    const robes = item.id === 'king' || tab === 'robe';
    const crowned = robes ? you.king : you.name;
    const key = tab === 'hand' ? item.id : `${item.id}|${base.skin}|${base.hair}|${base.style}|${you.color}|${crowned === you.king}|${you.theme}`;
    const done = this.drawn.get(key);
    if (done) {
      canvas.getContext('2d')?.putImageData(done, 0, 0);
      return canvas;
    }
    const waiting = this.queue.find((j) => j.key === key);
    if (waiting) waiting.canvases.push(canvas);
    else {
      const model = item.model ? loadModel(item.model).catch(() => undefined) : undefined;
      this.queue.push(tab === 'hand' ? { key, held: item, model, canvases: [canvas] } : { key, look: pick(base, item, !!you.king && crowned === you.king), tab, crowned, theme: you.theme, model, canvases: [canvas] });
    }
    this.person?.setColor(you.color);
    void this.work(you.color);
    return canvas;
  }

  /** Forgets what's waiting (the window closed): what's drawn already stays. */
  clear() {
    this.queue.length = 0;
  }

  /** Draws what's waiting, one picture every few frames, until nothing is. */
  private async work(color: string) {
    if (this.working) return;
    this.working = true;
    try {
      while (this.queue.length) {
        const job = this.queue[0];
        await job.model;
        let art: ImageData | null;
        if ('held' in job) {
          const piece = await make(job.held).catch((err: unknown) => (console.error(`${job.held.id} didn't load`, err), null));
          art = piece && this.queue[0] === job ? this.drawHeld(piece) : null;
          // Made in code, its geometry is its own (a model's copy shares the model's).
          if (piece && !job.held.model) piece.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
        } else {
          const person = (this.person ??= this.makePerson(color));
          person.setCostume(job.theme);
          person.setLook(job.look);
          crownIfKing(person, job.crowned, job.look);
          // A piece in a slot, or the robes' model, comes in a frame or two after the look asks for it.
          for (let i = 0; i < 3; i++) {
            person.update(1 / 60, 0, false, false);
            await frame();
          }
          art = this.queue[0] === job ? this.drawYou(job.tab) : null;
        }
        if (this.queue[0] !== job) continue;
        this.queue.shift();
        if (!art) continue;
        this.drawn.set(job.key, art);
        for (const c of job.canvases) c.getContext('2d')?.putImageData(art, 0, 0);
      }
    } finally {
      this.working = false;
    }
  }

  private makePerson(color: string): Person {
    const person = new Person('', color, { skin: 0, hair: 0, style: 0 });
    person.showLabel(false);
    this.scene.add(person.root);
    return person;
  }

  /** The little you, framed for `tab`. */
  private drawYou(tab: OnYou): ImageData {
    const f = FRAMES[tab];
    const flat = Math.cos(f.pitch) * f.dist;
    this.camera.position.set(Math.sin(f.yaw) * flat, f.y + Math.sin(f.pitch) * f.dist, Math.cos(f.yaw) * flat);
    this.camera.lookAt(0, f.y, 0);
    return this.render();
  }

  /** `piece` on its own, near enough that it fills the picture whatever its size: a cup, a staff. */
  private drawHeld(piece: THREE.Object3D): ImageData {
    this.scene.add(piece);
    const ball = new THREE.Box3().setFromObject(piece).getBoundingSphere(new THREE.Sphere());
    const dist = ball.radius / Math.sin((this.camera.fov * Math.PI) / 360) / HELD.fill;
    const flat = Math.cos(HELD.pitch) * dist;
    this.camera.position.set(ball.center.x + Math.sin(HELD.yaw) * flat, ball.center.y + Math.sin(HELD.pitch) * dist, ball.center.z + Math.cos(HELD.yaw) * flat);
    this.camera.lookAt(ball.center);
    if (this.person) this.person.root.visible = false;
    const art = this.render();
    if (this.person) this.person.root.visible = true;
    piece.removeFromParent();
    return art;
  }

  /** What the camera sees, off screen and back, the renderer left as it was. */
  private render(): ImageData {
    const r = this.renderer;
    const was = { target: r.getRenderTarget(), color: r.getClearColor(new THREE.Color()), alpha: r.getClearAlpha(), autoClear: r.autoClear, shadows: r.shadowMap.autoUpdate };
    r.setRenderTarget(this.target);
    r.setClearColor(0x000000, 0);
    r.autoClear = true;
    r.shadowMap.autoUpdate = false;
    r.render(this.scene, this.camera);
    r.readRenderTargetPixels(this.target, 0, 0, SIZE, SIZE, this.pixels);
    r.setRenderTarget(was.target);
    r.setClearColor(was.color, was.alpha);
    r.autoClear = was.autoClear;
    r.shadowMap.autoUpdate = was.shadows;
    // Upside down off the target: the first row read is the bottom one.
    const art = new ImageData(SIZE, SIZE);
    for (let y = 0; y < SIZE; y++) art.data.set(this.pixels.subarray((SIZE - 1 - y) * SIZE * 4, (SIZE - y) * SIZE * 4), y * SIZE * 4);
    return art;
  }
}
