// The cards as things you can pick up: each a solid card (body.ts) wearing its face and back (face.ts, back.ts)
// in the holographic material (holo.ts), moved by its own hand (motion.ts), its laser and its insides following
// the way it moves (drift.ts). One WebGL renderer, kept off the page, draws each card that is moving and copies it
// onto that card's own canvas in its slot: the cards scroll with the page like anything else on it, a card lying
// still costs nothing, and a card turning past its neighbours is drawn over them. Without WebGL a slot shows its
// card's face, flat.
import * as THREE from 'three';
import type { LevelCard } from '../../shared/level-cards';
import { paintBack } from './back';
import { cardGeometry, HEIGHT, THICKNESS, WIDTH } from './body';
import { Drift } from './drift';
import { CARD_W, OUTER_RADIUS, paintCarvedFace, paintFace, paintFaceMap } from './face';
import { canvasTexture, dataTexture, holoMaterial } from './holo';
import { Interior, WINDOW_H, WINDOW_W, WINDOW_X, WINDOW_Y, type Avatar } from './interior';
import { carvingOf, type Look } from './looks';
import { Motion } from './motion';
import { cardText } from './words';

/** How far past the card its canvas reaches on every side, in card widths: room to turn and lift in. */
const MARGIN = 0.25;
/** The camera's angle of view, top to bottom, in degrees: how much a turned card's near edge looms. */
const FOV = 28;
/** How far toward you a card in the hand comes, in card widths. */
const LIFT = 0.14;
/** How long after a trackpad's last swipe the fingers count as lifted, in milliseconds. */
const SWIPE_END = 90;
/** A turn from the arrow keys, in radians a second. */
const KEY_SPIN = 16;
/** The sharpest the canvases are drawn, in device pixels per CSS pixel. */
const MAX_DPR = 3;

let gl: THREE.WebGLRenderer | null | undefined;
let geometry: THREE.BufferGeometry;

/** The one renderer, made when the first card needs it; null where there is no WebGL. */
function renderer(): THREE.WebGLRenderer | null {
  if (gl !== undefined) return gl;
  try {
    gl = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    gl.setPixelRatio(1);
    gl.setClearColor(0x000000, 0);
    gl.autoClear = false;
    geometry = cardGeometry();
    // three.js puts its own state back after a lost context; the cards need drawing again.
    gl.domElement.addEventListener('webglcontextrestored', () => views.forEach(wake));
  } catch {
    gl = null;
  }
  return gl;
}

/** What the cards' insides are drawn into before each card is drawn (interior.ts): shared, and only as big as the
 * part of the canvas round a card's window, the one place the inside shows; one that smooths edges, and one that
 * keeps them hard for pixel art (Avatar.crisp). Each only grows, so a card turning doesn't make it again. */
const insides: { smooth: THREE.WebGLRenderTarget | null; crisp: THREE.WebGLRenderTarget | null } = { smooth: null, crisp: null };
function insideTarget(r: THREE.WebGLRenderer, w: number, h: number, crisp: boolean): THREE.WebGLRenderTarget {
  const which = crisp ? 'crisp' : 'smooth';
  let inside = insides[which];
  if (!inside) {
    // Half floats keep the dark skies from banding; without them, bytes.
    const type = r.extensions.has('EXT_color_buffer_float') ? THREE.HalfFloatType : THREE.UnsignedByteType;
    inside = insides[which] = new THREE.WebGLRenderTarget(w, h, { type, samples: crisp ? 0 : 4 });
  } else if (inside.width < w || inside.height < h) inside.setSize(Math.max(inside.width, w), Math.max(inside.height, h));
  return inside;
}

/** How much bigger than the window lying still the part drawn round it is, for the window turned and lifted. */
const WINDOW_ROOM = 1.3;
const corner = new THREE.Vector3();

const views = new Set<CardView>();
const moving = new Set<CardView>();
let frame = 0;
let last = 0;

function wake(view: CardView) {
  moving.add(view);
  frame ||= requestAnimationFrame(tick);
}

function tick(now: number) {
  const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
  frame = 0;
  for (const view of [...moving]) if (!view.frame(dt)) moving.delete(view);
  last = moving.size ? now : 0;
  if (moving.size) frame = requestAnimationFrame(tick);
}

const resized = new ResizeObserver((entries) => {
  for (const e of entries) for (const view of views) if (view.slot === e.target) view.resize();
});

/** One card in its slot on the page. */
export class CardView {
  readonly slot = document.createElement('div');
  private readonly canvas = document.createElement('canvas');
  private readonly motion = new Motion();
  private readonly drift = new Drift();
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 10);
  private mesh: THREE.Mesh | null = null;
  private material: THREE.ShaderMaterial | null = null;
  private textures: THREE.Texture[] = [];
  /** What is inside the card behind the avatar's window, when the avatar stands in there in 3D. */
  private interior: Interior | null = null;
  /** Where your pointer is, in card widths from the card's middle (x right, y down), for the avatar to look at. */
  private pointerAt: { x: number; y: number } | null = null;
  /** The face as painted, which the slot shows flat without WebGL. */
  private face: HTMLCanvasElement | null = null;
  private pointer: number | null = null;
  private swipe: { x: number; at: number; timer: number } | null = null;
  private size = { w: 0, h: 0, dpr: 0 };

  constructor() {
    this.slot.className = 'lc-slot';
    this.slot.tabIndex = 0;
    this.slot.setAttribute('role', 'img');
    this.slot.append(this.canvas);
    this.slot.addEventListener('pointerdown', this.down);
    this.slot.addEventListener('pointermove', this.move);
    this.slot.addEventListener('pointerup', this.up);
    this.slot.addEventListener('pointercancel', this.up);
    this.slot.addEventListener('pointerleave', this.leave);
    this.slot.addEventListener('wheel', this.wheel, { passive: false });
    this.slot.addEventListener('keydown', this.key);
    views.add(this);
    resized.observe(this.slot);
  }

  /** Paints `card` in `look` onto this card, front and back; with `avatar`, the avatar stands inside the card, in
   * 3D, behind its window, and the face painted flat (without WebGL) shows the card's portrait or the sprite. */
  show(card: LevelCard, look: Look, avatar?: () => Avatar, portrait?: HTMLImageElement) {
    this.slot.setAttribute('aria-label', `${card.name} LV ${card.level} ${cardText(card, 'tier')}`);
    const r = renderer();
    // The face the card wears, its letters cut, and the face painted flat, which is the same face when the avatar
    // does not stand in the window.
    const worn = r ? paintCarvedFace(card, look, avatar ? { hole: true } : { portrait }) : null;
    this.face = worn && !avatar ? worn.face : paintFace(card, look, { portrait });
    if (r && worn) {
      const anisotropy = r.capabilities.getMaxAnisotropy();
      // The map says where the foil and glitter are, and the relief where the letters are cut: plain numbers.
      const map = dataTexture(paintFaceMap(look), anisotropy);
      const relief = dataTexture(worn.relief, anisotropy);
      const front = canvasTexture(worn.face, anisotropy);
      // Premultiplied, so the window's edge doesn't darken as the face is filtered.
      front.premultiplyAlpha = !!avatar;
      const textures = [front, canvasTexture(paintBack(card, look), anisotropy), map, relief];
      const material = holoMaterial(front, textures[1], map, look.foil, !!avatar, { relief, cut: carvingOf(card) });
      this.textures.forEach((t) => t.dispose());
      this.material?.dispose();
      this.interior?.dispose();
      this.textures = textures;
      this.material = material;
      this.interior = avatar ? new Interior(card, look, avatar()) : null;
      if (this.mesh) this.mesh.material = material;
      else this.scene.add((this.mesh = new THREE.Mesh(geometry, material)));
    }
    wake(this);
  }

  dispose() {
    views.delete(this);
    moving.delete(this);
    resized.unobserve(this.slot);
    if (this.swipe) clearTimeout(this.swipe.timer);
    this.textures.forEach((t) => t.dispose());
    this.material?.dispose();
    this.interior?.dispose();
    this.slot.remove();
  }

  /** Sizes the canvas to the slot and the room round it, and the camera so a card lying still fills the slot. */
  resize() {
    const w = this.slot.clientWidth;
    const h = this.slot.clientHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    const margin = w * MARGIN;
    Object.assign(this.canvas.style, { left: `${-margin}px`, top: `${-margin}px`, width: `${w + 2 * margin}px`, height: `${h + 2 * margin}px` });
    this.size = { w: Math.round((w + 2 * margin) * dpr), h: Math.round((h + 2 * margin) * dpr), dpr };
    this.canvas.width = this.size.w;
    this.canvas.height = this.size.h;
    const tall = HEIGHT + 2 * MARGIN * WIDTH;
    const distance = tall / 2 / Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    this.camera.aspect = this.size.w / this.size.h;
    this.camera.position.set(0, 0, THICKNESS / 2 + distance);
    this.camera.near = distance * 0.4;
    this.camera.far = distance * 2;
    this.camera.updateProjectionMatrix();
    wake(this);
  }

  /** Moves the card on by `dt` seconds and draws it; false once it lies still. */
  frame(dt: number): boolean {
    if ((window.devicePixelRatio || 1) !== this.size.dpr && this.size.dpr) this.resize();
    const going = this.motion.step(dt);
    const drifting = this.drift.step(dt, this.motion);
    const inside = this.interior?.step(dt, this.motion, this.pointerAt, this.drift) ?? false;
    this.slot.classList.toggle('lc-active', going);
    this.draw();
    return going || drifting || inside;
  }

  private draw() {
    const { w, h } = this.size;
    const ctx = this.canvas.getContext('2d');
    if (!ctx || !w || !h) return;
    ctx.clearRect(0, 0, w, h);
    const r = renderer();
    if (!r || !this.mesh) {
      if (!this.face) return;
      const width = this.slot.clientWidth * this.size.dpr;
      const margin = width * MARGIN;
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(margin, margin, w - 2 * margin, h - 2 * margin, (width * OUTER_RADIUS) / CARD_W);
      ctx.clip();
      ctx.drawImage(this.face, margin, margin, w - 2 * margin, h - 2 * margin);
      ctx.restore();
      return;
    }
    const target = r.getSize(new THREE.Vector2());
    if (target.x < w || target.y < h) r.setSize(Math.max(target.x, w), Math.max(target.y, h), false);
    const m = this.motion;
    this.mesh.rotation.set(m.pitch, m.yaw, 0);
    this.mesh.position.z = m.lift * LIFT;
    if (this.material) {
      const u = this.material.uniforms;
      (u.uGrain.value as THREE.Vector2).set(Math.cos(this.drift.grain), Math.sin(this.drift.grain));
      u.uFlow.value = this.drift.flow;
      u.uRush.value = this.drift.rush;
    }
    if (this.interior && this.material) {
      this.interior.root.rotation.copy(this.mesh.rotation);
      this.interior.root.position.copy(this.mesh.position);
      // Only the part of the canvas round the window is drawn, pixel for pixel as the canvas has it.
      const [x0, y0, x1, y1] = this.windowOnCanvas(w, h);
      const card = w / (1 + 2 * MARGIN);
      const into = insideTarget(r, Math.max(Math.ceil(WINDOW_W * card * WINDOW_ROOM), x1 - x0), Math.max(Math.ceil(WINDOW_H * card * WINDOW_ROOM), y1 - y0), this.interior.crisp);
      const left = Math.round((x0 + x1 - into.width) / 2);
      const top = Math.round((y0 + y1 - into.height) / 2);
      this.camera.setViewOffset(w, h, left, top, into.width, into.height);
      this.interior.render(r, this.camera, into);
      this.camera.clearViewOffset();
      this.material.uniforms.uInner.value = into.texture;
      (this.material.uniforms.uInnerAt.value as THREE.Vector4).set(left, h - top - into.height, into.width, into.height);
    }
    r.setViewport(0, 0, w, h);
    r.setScissor(0, 0, w, h);
    r.setScissorTest(true);
    r.clear();
    r.render(this.scene, this.camera);
    // WebGL counts rows from the bottom: the card is in the canvas's bottom left corner.
    ctx.drawImage(r.domElement, 0, r.domElement.height - h, w, h, 0, 0, w, h);
  }

  /** Where the card's window is on its canvas just now, in canvas pixels from the top left: left, top, right, bottom. */
  private windowOnCanvas(w: number, h: number): [number, number, number, number] {
    const mesh = this.mesh!;
    mesh.updateMatrixWorld();
    this.camera.updateMatrixWorld();
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      corner.set(WINDOW_X + (sx * WINDOW_W) / 2, WINDOW_Y + (sy * WINDOW_H) / 2, THICKNESS / 2).applyMatrix4(mesh.matrixWorld).project(this.camera);
      const x = ((corner.x + 1) / 2) * w;
      const y = ((1 - corner.y) / 2) * h;
      [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
    }
    // A few pixels more on every side, for the face's edge round the window as it is filtered.
    return [Math.floor(x0) - 4, Math.floor(y0) - 4, Math.ceil(x1) + 4, Math.ceil(y1) + 4];
  }

  private down = (e: PointerEvent) => {
    if (this.pointer !== null || (e.pointerType === 'mouse' && e.button !== 0)) return;
    if (this.swipe) clearTimeout(this.swipe.timer);
    this.swipe = null;
    this.pointer = e.pointerId;
    this.slot.setPointerCapture(e.pointerId);
    this.slot.classList.add('lc-held');
    this.motion.grab(e.clientX, e.clientY, this.slot.clientWidth, e.timeStamp);
    this.point(e);
    wake(this);
  };

  /** Notes where the pointer is against the card, for the avatar to look at. */
  private point(e: PointerEvent) {
    const box = this.slot.getBoundingClientRect();
    this.pointerAt = { x: (e.clientX - box.left) / box.width - 0.5, y: (e.clientY - box.top - box.height / 2) / box.width };
  }

  private move = (e: PointerEvent) => {
    if (e.pointerId === this.pointer) {
      for (const p of e.getCoalescedEvents?.() ?? [e]) this.motion.drag(p.clientX, p.clientY, p.timeStamp);
    } else if (this.pointer === null && e.pointerType === 'mouse') {
      const box = this.slot.getBoundingClientRect();
      this.motion.lean({ x: (e.clientX - box.left) / box.width - 0.5, y: (e.clientY - box.top) / box.height - 0.5 });
    } else return;
    this.point(e);
    wake(this);
  };

  private up = (e: PointerEvent) => {
    if (e.pointerId !== this.pointer) return;
    this.pointer = null;
    this.slot.classList.remove('lc-held');
    this.motion.release(e.timeStamp);
    // A finger lifted is gone; a mouse stays where it is.
    if (e.pointerType !== 'mouse') this.pointerAt = null;
    wake(this);
  };

  private leave = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse' || this.pointer !== null) return;
    this.motion.lean(null);
    this.pointerAt = null;
    wake(this);
  };

  /** Two fingers sideways on a trackpad turn the card as a drag would; up and down still scroll the page. */
  private wheel = (e: WheelEvent) => {
    if (this.pointer !== null || Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
    e.preventDefault();
    const by = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? e.deltaX * 16 : e.deltaX;
    if (!this.swipe) {
      this.swipe = { x: 0, at: 0, timer: 0 };
      this.motion.grab(0, 0, this.slot.clientWidth, e.timeStamp, false);
    }
    this.swipe.x -= by;
    this.swipe.at = e.timeStamp;
    this.motion.drag(this.swipe.x, 0, e.timeStamp);
    clearTimeout(this.swipe.timer);
    this.swipe.timer = window.setTimeout(() => {
      // Let go as of the last swipe, so the turn keeps the speed the fingers gave it.
      const at = this.swipe?.at ?? performance.now();
      this.swipe = null;
      this.motion.release(at);
      wake(this);
    }, SWIPE_END);
    wake(this);
  };

  private key = (e: KeyboardEvent) => {
    const way = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!way) return;
    e.preventDefault();
    this.motion.spin(way * KEY_SPIN);
    wake(this);
  };
}
