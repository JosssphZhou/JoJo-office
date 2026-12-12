// What is inside a card behind the avatar's window (face.ts paints the window see-through): the window's sky far
// back, the avatar between it and the window. They turn with the card, and since they lie deeper than the face,
// they slide against the window's frame as it turns, the sky most; and they trail behind the way the card moves
// (drift.ts), the sky most again. The avatar moves on its own besides (avatar-motion.ts). The card's camera draws
// all this into a picture (stage.ts) that the face shows through its window (holo.ts).
import * as THREE from 'three';
import type { LevelCard } from '../../shared/level-cards';
import { AvatarMotion, type AvatarPose } from './avatar-motion';
import { THICKNESS } from './body';
import type { Drift } from './drift';
import { CARD_H, CARD_W, paintSky, SKY_SPAN, WINDOW } from './face';
import { LIGHT } from './holo';
import type { Look } from './looks';
import type { Motion } from './motion';

/** The window's middle, width and height, in card widths from the card's middle (y up). */
export const WINDOW_X = ((WINDOW[0] + WINDOW[2]) / 2 - CARD_W / 2) / CARD_W;
export const WINDOW_Y = (CARD_H / 2 - (WINDOW[1] + WINDOW[3]) / 2) / CARD_W;
export const WINDOW_W = (WINDOW[2] - WINDOW[0]) / CARD_W;
export const WINDOW_H = (WINDOW[3] - WINDOW[1]) / CARD_W;
/** How deep behind the face the avatar stands and the sky hangs, in card widths. */
const AVATAR_DEPTH = 0.09;
const SKY_DEPTH = 0.26;
/** How far the avatar floats up toward the window while the card is held, in card widths. */
const FLOAT = 0.055;
/** How far in front of the card your pointer is taken to be, in card widths, for the avatar to look at it. */
const LOOK = 1.1;
/** How far the avatar trails behind the way the card moves, against the sky's trail: it stands nearer the front. */
const AVATAR_LAG = 0.4;
/** Moving the card hard, the avatar looks the way it goes, this far round and down, in radians, and leans into it. */
const LOOK_AHEAD = 0.6;
const LOOK_AHEAD_DOWN = 0.4;
const LEAN_INTO = 0.22;

/** What stands in the window. */
export interface Avatar {
  /** The figure, centered on the window, about as tall as the window. */
  object: THREE.Object3D;
  /** How far it may turn against the card, in radians: a flat picture less than a solid figure. */
  reach: number;
  /** Pixel art whose edges stay hard: the card's inside is then drawn without smoothing any edge. */
  crisp?: boolean;
  /** Takes the pose itself, say by drawing its figure again from the new angle; otherwise it is turned whole. */
  pose?(p: AvatarPose): void;
  /** Draws whatever it draws off the page, before the inside of the card is drawn. */
  prepare?(r: THREE.WebGLRenderer): void;
  dispose(): void;
}

const wrap = (a: number) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
const clamp = (x: number, r: number) => Math.max(-r, Math.min(r, x));

export class Interior {
  readonly scene = new THREE.Scene();
  /** Turned and lifted as the card is. */
  readonly root = new THREE.Group();
  /** The look's deepest color, what is behind everything. */
  readonly deep: THREE.Color;
  private readonly motion = new AvatarMotion();
  private readonly holder = new THREE.Group();
  private readonly sky: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly target: AvatarPose = { turn: 0, nod: 0, float: 0, roll: 0 };

  constructor(
    card: LevelCard,
    look: Look,
    private readonly avatar: Avatar,
  ) {
    this.deep = new THREE.Color(look.deep);
    const skyMap = new THREE.CanvasTexture(paintSky(card, look));
    skyMap.colorSpace = THREE.SRGBColorSpace;
    skyMap.anisotropy = 4;
    const span = SKY_SPAN * WINDOW_W;
    this.sky = new THREE.Mesh(new THREE.PlaneGeometry(span, span), new THREE.MeshBasicMaterial({ map: skyMap }));
    this.sky.position.set(WINDOW_X, WINDOW_Y, THICKNESS / 2 - SKY_DEPTH);
    this.holder.position.set(WINDOW_X, WINDOW_Y, THICKNESS / 2 - AVATAR_DEPTH);
    this.holder.add(avatar.object);
    // The room's light, where the card's glare comes from; a soft light all round; the sky's glow from behind.
    const key = new THREE.DirectionalLight('#fff4e8', 3.4);
    key.position.copy(LIGHT);
    const rim = new THREE.DirectionalLight(new THREE.Color(look.aura).lerp(new THREE.Color('#ffffff'), 0.45), 2.6);
    rim.position.set(WINDOW_X + 0.4, WINDOW_Y + 0.5, -1);
    rim.target = this.holder;
    this.root.add(this.sky, this.holder, rim);
    this.scene.add(this.root, key, new THREE.HemisphereLight('#efe8ff', '#4a3a6a', 2.2));
  }

  /** Whether the inside is drawn without smoothing edges (Avatar.crisp). */
  get crisp() {
    return !!this.avatar.crisp;
  }

  /** Moves the avatar on by `dt` seconds after the card; `pointer` is where your pointer is, in card widths from
   * the card's middle (x right, y down), or null; `drift` is how the card is moving. False once the avatar is still. */
  step(dt: number, card: Motion, pointer: { x: number; y: number } | null, drift: Drift): boolean {
    const reach = this.avatar.reach;
    const yaw = wrap(card.yaw);
    // It looks at your pointer; the harder the card moves, the more it looks the way the card goes instead.
    const { rush, way } = drift;
    const lookYaw = (pointer ? Math.atan2(pointer.x - WINDOW_X, LOOK) : 0) * (1 - rush) + way.x * LOOK_AHEAD * rush;
    const lookDown = (pointer ? Math.atan2(pointer.y + WINDOW_Y, LOOK) : 0) * (1 - rush) - way.y * LOOK_AHEAD_DOWN * rush;
    // Facing out of the window as the card turns; with the card's back toward you, it simply turns with it.
    this.target.turn = Math.abs(yaw) < Math.PI / 2 ? clamp(lookYaw - yaw, reach) : 0;
    this.target.nod = clamp(lookDown - card.pitch, reach * 0.6);
    this.target.float = card.lift;
    // Leaning into the way the card moves: its top goes that way.
    this.target.roll = -way.x * rush * LEAN_INTO;
    const going = this.motion.step(dt, this.target);
    const p = this.motion.pose;
    this.sky.position.x = WINDOW_X + drift.lag.x;
    this.sky.position.y = WINDOW_Y + drift.lag.y;
    this.holder.position.x = WINDOW_X + drift.lag.x * AVATAR_LAG;
    this.holder.position.y = WINDOW_Y + drift.lag.y * AVATAR_LAG;
    this.holder.position.z = THICKNESS / 2 - AVATAR_DEPTH + p.float * FLOAT;
    this.holder.scale.setScalar(1 + p.float * 0.05);
    if (this.avatar.pose) {
      this.holder.rotation.set(0, 0, p.roll);
      this.avatar.pose(p);
    } else this.holder.rotation.set(p.nod, p.turn, p.roll);
    return going;
  }

  /** Draws the inside of the card from `camera` into `target`. */
  render(r: THREE.WebGLRenderer, camera: THREE.Camera, target: THREE.WebGLRenderTarget) {
    this.avatar.prepare?.(r);
    r.setRenderTarget(target);
    r.setClearColor(this.deep, 1);
    r.clear();
    r.render(this.scene, camera);
    r.setRenderTarget(null);
    r.setClearColor(0x000000, 0);
  }

  dispose() {
    this.sky.geometry.dispose();
    this.sky.material.map?.dispose();
    this.sky.material.dispose();
    this.avatar.dispose();
  }
}
