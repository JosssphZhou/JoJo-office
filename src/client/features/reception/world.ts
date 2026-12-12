import * as THREE from 'three';
import { RECEPTION, type GuestNote } from '../../../shared/reception';
import { model, paintModel, palette } from '../../world/models';
import { mergeByColor, mesh, roundedBox, toon, toonUnique } from '../../world/toon';
import { SCENE } from '../../world/scene-text';
import type { Collider, Interactable } from '../../world/types';
import type { Fixture } from '../../world/office/fixture';
import { BOARD_PX, paintBoard } from './board';

// The lobby's reception desk (shared/reception.ts): Kenney's desk in the office's wood, a service bell and an open
// guestbook on its front edge, and behind it the board the guestbook's notes are pinned up on. Built on every
// floor and shown in the lobby only (index.ts).

/** The desk in the office's wood: its top and sides, and its handles. */
const DESK_COLORS = { wood: '#c98b5a', metal: '#8a5a3b' };
/** Turns the model's long side from x to z, its front (the side away from the drawers) toward the aisle (+x). */
const DESK_YAW = Math.PI / 2;
/** What a ray picks the bell and the book by: an invisible box round each, a little bigger than it is, which rays still hit. */
const PICK = new THREE.MeshBasicMaterial({ visible: false });
/** How long the bell keeps ringing to look at (s): the shake, the glow and the spreading ring. */
const RINGING = 1.0;
/** Where colliders go on a floor without the desk: out where nobody walks. */
const AWAY = { minX: 1e6, maxX: 1e6, minZ: 1e6, maxZ: 1e6 };

export interface Reception {
  group: THREE.Group;
  colliders: Collider[];
  bell: Interactable;
  book: Interactable;
  /** Shows it here (the lobby) or puts it away: hidden, out of the way and not to be used. */
  setShown(on: boolean): void;
  /** Rings the bell: its knob goes down and the dome shakes for a moment. */
  ring(): void;
  /** Pins `notes` (newest first) up on the board. */
  showNotes(notes: readonly GuestNote[]): void;
  update(t: number, dt: number): void;
}

/** The desk: Kenney's model scaled to the desk's height, or a plain wooden block when it couldn't load. */
function desk(): THREE.Object3D {
  const { top, long, deep } = RECEPTION;
  const loaded = model('reception-desk');
  if (!loaded) return mesh(roundedBox(deep, top, long, 0.04), toon(DESK_COLORS.wood), 0, top / 2, 0);
  const prop = loaded.scene;
  const bounds = new THREE.Box3().setFromObject(prop);
  const size = bounds.getSize(new THREE.Vector3());
  const centre = bounds.getCenter(new THREE.Vector3());
  prop.position.sub(new THREE.Vector3(centre.x, bounds.min.y, centre.z));
  const root = new THREE.Group();
  root.add(prop);
  // Its own proportions, as long as the desk is meant to be.
  root.scale.setScalar(long / Math.max(size.x, size.z));
  root.rotation.y = DESK_YAW;
  paintModel(root, palette(DESK_COLORS));
  return root;
}

/** The service bell: a dark base, a brass dome, and the knob on top that rings it. */
function serviceBell() {
  const bell = new THREE.Group();
  bell.name = 'reception-bell';
  // Its own brass, so it can glow when it rings without lighting up everything else that's brass.
  const brass = toonUnique('#e3b448');
  brass.emissive = new THREE.Color('#ffb703');
  brass.emissiveIntensity = 0;
  bell.add(mesh(new THREE.CylinderGeometry(0.085, 0.09, 0.018, 24), toon('#3a281c'), 0, 0.009, 0));
  const dome = mesh(new THREE.SphereGeometry(0.068, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), brass, 0, 0.018, 0);
  bell.add(dome);
  const knob = new THREE.Group();
  knob.add(mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.03, 8), brass, 0, 0.015, 0, false));
  knob.add(mesh(new THREE.SphereGeometry(0.013, 12, 8), brass, 0, 0.032, 0, false));
  knob.position.y = 0.083;
  bell.add(knob);
  // A ring of sound spreading out over the desk when it rings, like the gong's, so it's seen from across the floor.
  const waveMat = new THREE.MeshBasicMaterial({ color: '#ffe08a', transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
  const wave = new THREE.Mesh(new THREE.RingGeometry(0.075, 0.095, 40), waveMat);
  wave.rotation.x = -Math.PI / 2;
  wave.position.y = 0.05;
  wave.visible = false;
  bell.add(wave);
  bell.add(mesh(new THREE.BoxGeometry(0.3, 0.2, 0.3), PICK, 0, 0.1, 0, false));
  return { bell, dome, knob, brass, wave, waveMat };
}

/** The guestbook lying open, its pages toward whoever comes up to the desk, and a pen beside it: one mesh, and its pick box. */
function guestbook() {
  const parts = new THREE.Group();
  parts.add(mesh(new THREE.BoxGeometry(0.27, 0.012, 0.38), toon('#a8322f'), 0, 0.006, 0));
  const page = toon('#fff8e8');
  for (const side of [-1, 1]) {
    const leaf = mesh(new THREE.BoxGeometry(0.25, 0.016, 0.175), page, 0, 0.02, side * 0.092);
    leaf.rotation.x = side * 0.06;
    parts.add(leaf);
  }
  // A few lines already written on each page.
  const ink = toon('#7a5a45');
  for (const side of [-1, 1]) for (let i = 0; i < 4; i++) parts.add(mesh(new THREE.BoxGeometry(0.004, 0.002, 0.12), ink, -0.07 + i * 0.045, 0.029, side * 0.092, false));
  const pen = mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.15, 8), toon('#2b2d42'), 0.1, 0.012, 0.24, false);
  pen.rotation.x = Math.PI / 2;
  pen.rotation.z = 0.4;
  parts.add(pen);
  const book = new THREE.Group();
  book.add(mergeByColor(parts));
  book.add(mesh(new THREE.BoxGeometry(0.36, 0.1, 0.5), PICK, 0, 0.05, 0, false));
  return book;
}

/** The board behind the desk, facing the aisle: its two posts and frame, and its face with the notes painted on it. */
function board(canvas: HTMLCanvasElement) {
  const { boardWidth: w, boardHeight: h, boardBottom: bottom } = RECEPTION;
  const frame = new THREE.Group();
  const post = toon('#8a5a3b');
  for (const side of [-1, 1]) frame.add(mesh(new THREE.BoxGeometry(0.07, bottom + h, 0.07), post, 0, (bottom + h) / 2, side * (w / 2 + 0.02)));
  frame.add(mesh(roundedBox(0.06, h + 0.08, w + 0.08, 0.03), toon(SCENE.signSide), 0, bottom + h / 2, 0));
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: texture }));
  face.position.set(0.035, bottom + h / 2, 0);
  face.rotation.y = Math.PI / 2;
  return { frame, face, texture };
}

export function buildReception(): Reception {
  const { x, z, long, deep, top, bellZ, bookZ, boardX, boardWidth, boardHeight, boardBottom } = RECEPTION;
  const group = new THREE.Group();
  group.name = 'reception';
  const deskModel = desk();
  deskModel.position.set(x, 0, z);
  // What the desk takes up as it stands: the bell and the book sit on its top, near its front edge.
  deskModel.updateMatrixWorld(true);
  const deskBounds = new THREE.Box3().setFromObject(deskModel);
  const deskTop = deskBounds.isEmpty() ? top : deskBounds.max.y;
  const deskFront = deskBounds.isEmpty() ? x + deep / 2 : deskBounds.max.x;

  const front = deskFront - 0.16;
  const { bell, dome, knob, brass, wave, waveMat } = serviceBell();
  bell.position.set(front, deskTop, bellZ);
  group.add(bell);
  const book = guestbook();
  book.position.set(front - 0.04, deskTop, bookZ);
  group.add(book);

  const canvas = document.createElement('canvas');
  canvas.width = BOARD_PX.w;
  canvas.height = BOARD_PX.h;
  const notes: GuestNote[] = [];
  paintBoard(canvas, notes);
  const sign = board(canvas);
  sign.frame.position.set(boardX, 0, z);
  sign.face.position.x += boardX;
  sign.face.position.z = z;
  // The desk and the board's posts and frame never move: one mesh for all of them, and the board's face.
  const fixed = new THREE.Group();
  fixed.add(deskModel, sign.frame);
  group.add(mergeByColor(fixed), sign.face);
  // Canvas text only picks up the office's font once it has loaded.
  let shownNotes: readonly GuestNote[] = notes;
  void document.fonts.ready.then(() => {
    paintBoard(canvas, shownNotes);
    sign.texture.needsUpdate = true;
  });

  const deskBox: Collider = deskBounds.isEmpty()
    ? { minX: x - deep / 2, maxX: x + deep / 2, minZ: z - long / 2, maxZ: z + long / 2, top }
    : { minX: deskBounds.min.x, maxX: deskBounds.max.x, minZ: deskBounds.min.z, maxZ: deskBounds.max.z, top: deskTop };
  const boardBox: Collider = { minX: boardX - 0.06, maxX: boardX + 0.06, minZ: z - boardWidth / 2 - 0.06, maxZ: z + boardWidth / 2 + 0.06, top: boardBottom + boardHeight };
  const colliders = [deskBox, boardBox];
  const placed = colliders.map((c) => ({ ...c }));
  // Anywhere along the desk's front is near one of them; the nearer one is what E uses (see input/pointer.ts).
  const bellIt: Interactable = { kind: 'bell', x: x + deep / 2, z: bellZ, radius: 1.2 };
  const bookIt: Interactable = { kind: 'guestbook', x: x + deep / 2, z: bookZ, radius: 1.2 };
  bell.userData.interact = bellIt;
  book.userData.interact = bookIt;

  /** How long ago the bell was rung (s), counting up while it rings. */
  let rang = Infinity;
  return {
    group,
    colliders,
    bell: bellIt,
    book: bookIt,
    setShown(on) {
      group.visible = on;
      bellIt.off = bookIt.off = !on;
      colliders.forEach((c, i) => Object.assign(c, on ? placed[i] : AWAY));
    },
    ring() {
      rang = 0;
    },
    showNotes(next) {
      shownNotes = next;
      paintBoard(canvas, next);
      sign.texture.needsUpdate = true;
    },
    update(_t, dt) {
      if (rang > RINGING) return;
      rang += dt;
      const left = Math.max(0, 1 - rang / RINGING);
      // The knob goes down and comes back up; the dome shakes, glows and settles; the ring spreads and fades.
      knob.position.y = 0.083 - 0.014 * Math.max(0, 1 - rang / 0.12);
      const shake = Math.sin(rang * 55) * 0.14 * left * left;
      dome.rotation.z = shake;
      dome.rotation.x = shake * 0.6;
      brass.emissiveIntensity = 0.6 * left * left;
      wave.visible = left > 0;
      wave.scale.setScalar(1 + rang * 7);
      waveMat.opacity = 0.75 * left;
    },
  };
}

declare module '../../world/types' {
  interface OfficeHandles {
    /** The lobby's reception desk, its bell, guestbook and board (shown in the lobby only, see index.ts). */
    reception: Reception;
  }
}

/** The reception desk, in the info band's east end on the right as you come out of the elevator. */
export const reception: Fixture<'reception'> = () => {
  const built = buildReception();
  return { group: built.group, colliders: built.colliders, interactables: [built.bell, built.book], handle: { reception: built }, update: (t, dt) => built.update(t, dt) };
};
