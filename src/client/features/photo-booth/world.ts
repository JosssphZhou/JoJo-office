import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PHOTO_BOOTH, PHOTO_BOXES, PHOTO_CAMERA, PHOTO_INSIDE, PHOTO_RUG, PHOTO_WALL_STAND, boothPoint } from '../../../shared/photo-booth';
import { tr } from '../../i18n';
import { model, paintModel, palette } from '../../world/models';
import type { Fixture } from '../../world/office/fixture';
import { mergeByColor, mergeByMaterial, mesh, roundedBox, textPlane, toon, toonUnique } from '../../world/toon';
import type { Collider, Interactable } from '../../world/types';
import { buildPhotoWall, type PhotoWall } from './wall';

// The lobby's photo booth (shared/photo-booth.ts has where everything is): three walls in the floor's wall color with
// a wooden cap, open to the north; over the opening a dark wooden beam with 「合照亭」 on a sign standing on it, a row
// of seven little bulbs along its inside, and under its middle the camera, looking down at a round rug. On the back
// wall a pleated blue curtain under a gold fringe; on the outside of the east wall, the six newest photos. What never
// moves is a few meshes; the bulbs, the camera's flash and the white sheet that flashes over the curtain are their
// own, as they light up. It casts no light. Built on every floor, up where the floor's shape has it (setTable).

const WOOD = '#c98b5a';
const WOOD_DARK = '#8a5a3b';
const GOLD = '#e9b949';
const CURTAIN = '#2a6f97';
/** The bulbs' glow: as they are (0), and a step brighter as each count goes by (3, 2, 1). */
const BULB = '#ffd27a';
const BULB_GLOW = [0.35, 1.25, 0.95, 0.65];
/** How long the flash takes to fade (s): the bulbs and the camera's flash, and the white sheet over the curtain. */
const FLASH = 0.5;
const SHEET = 0.4;
/** What a ray picks the wall of photos by: an invisible slab in front of it, which rays still hit. */
const PICK = new THREE.MeshBasicMaterial({ visible: false });
/** Out where nobody walks: what's in the way of the booth on a floor without it. */
const AWAY = { minX: 1e6, maxX: 1e6, minZ: 1e6, maxZ: 1e6 };

export interface PhotoBoothModel {
  group: THREE.Group;
  /** Standing in the booth (E takes a picture), and at the wall of photos (E looks at them). Off where it doesn't stand. */
  booth: Interactable;
  wall: Interactable;
  photos: PhotoWall;
  /** Over the middle of the booth's front, where the countdown floats. */
  readonly above: THREE.Vector3;
  /** Whether it stands on the floor you're on. */
  shown: boolean;
  /** The bulbs a step brighter as the countdown goes: 3, 2, 1, or 0 for as they were. */
  setCount(n: number): void;
  /** The flash: the bulbs and the camera's flash go white and fade, and a white sheet flashes over the curtain. */
  flash(): void;
  /** Hides the white sheet for a moment (the picture is of the people, not of the flash): what puts it back. */
  hideSheet(): () => void;
  update(t: number, dt: number): void;
}

declare module '../../world/types' {
  interface OfficeHandles {
    /** The lobby's photo booth and its wall of photos (features/photo-booth). */
    photoBooth: PhotoBoothModel;
  }
}

/** A box `w` across, `h` high and `d` deep with its middle at (x, y, z). */
const box = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number) => mesh(new THREE.BoxGeometry(w, h, d), mat, x, y, z);

/** A group in the booth's own frame (x across it, z out toward its open front), turned to face the way it does. */
function inBoothFrame(): THREE.Group {
  const g = new THREE.Group();
  g.position.set(PHOTO_BOOTH.x, 0, PHOTO_BOOTH.z);
  g.rotation.y = PHOTO_BOOTH.rotY;
  return g;
}

/** A group where the camera is, its -z the way the picture is taken. */
function atCamera(): THREE.Group {
  const [x, y, z] = PHOTO_CAMERA.at;
  const [lx, ly, lz] = PHOTO_CAMERA.look;
  const g = new THREE.Group();
  g.position.set(x, y, z);
  // An object's lookAt turns its +z to the point: so +z away from the rug, its lens (-z) toward it.
  g.lookAt(2 * x - lx, 2 * y - ly, 2 * z - lz);
  return g;
}

/** A curtain `width` across (+x), `height` down from its top edge at the origin, in soft folds toward +z and back. */
function pleats(width: number, height: number): THREE.BufferGeometry {
  const across = Math.round(width / 0.04);
  const down = 4;
  const pos: number[] = [];
  for (let j = 0; j <= down; j++)
    for (let i = 0; i <= across; i++) {
      const u = (i / across) * width;
      pos.push(u - width / 2, -(j / down) * height, (Math.sin((u / 0.19) * Math.PI * 2) + 1) * 0.022);
    }
  const index: number[] = [];
  for (let j = 0; j < down; j++)
    for (let i = 0; i < across; i++) {
      const a = j * (across + 1) + i;
      const b = a + across + 1;
      index.push(a, b, a + 1, a + 1, b, b + 1);
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

/** The camera's body under the beam: dark, its lens toward the rug, a red light and a button, on an arm from the beam. */
function cameraBody(): THREE.Group {
  const rig = atCamera();
  rig.add(mesh(roundedBox(0.28, 0.17, 0.15, 0.03), toon('#2b2d42'), 0, 0, 0));
  const lens = mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.09, 20), toon('#1d1d1d'), 0, -0.005, -0.11);
  lens.rotation.x = Math.PI / 2;
  const glass = mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.012, 20), toon('#7fb7d8'), 0, -0.005, -0.16, false);
  glass.rotation.x = Math.PI / 2;
  rig.add(lens, glass);
  rig.add(mesh(new THREE.SphereGeometry(0.012, 10, 8), toon('#e63946'), 0.1, 0.05, -0.076, false));
  rig.add(mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.02, 12), toon(GOLD), -0.08, 0.095, 0, false));
  const [x, y, z] = PHOTO_CAMERA.at;
  const arm = mesh(new THREE.CylinderGeometry(0.018, 0.018, PHOTO_BOOTH.beam - y, 10), toon(WOOD_DARK), x, (PHOTO_BOOTH.beam + y) / 2, z);
  const both = new THREE.Group();
  both.add(rig, arm);
  return both;
}

/** The beam, the caps along the tops, the posts down the front, the sign's board, the curtain's rod and fringe: in the booth's frame. */
function trim(): { trim: THREE.Group; signY: number; board: number } {
  const { width: w, depth: d, height: h, wall: t, beam } = PHOTO_BOOTH;
  const g = inBoothFrame();
  const wood = toon(WOOD);
  const dark = toon(WOOD_DARK);
  const gold = toon(GOLD);
  g.add(box(w - 2 * t, h - beam, t, dark, 0, (beam + h) / 2, d / 2 - t / 2));
  const [cap, lip] = [0.05, 0.03];
  g.add(box(w + 2 * lip, cap, t + 2 * lip, wood, 0, h + cap / 2, -d / 2 + t / 2));
  g.add(box(w - 2 * t, cap, t + 2 * lip, wood, 0, h + cap / 2, d / 2 - t / 2));
  for (const side of [-1, 1]) {
    g.add(box(t + 2 * lip, cap, d + 2 * lip, wood, side * (w / 2 - t / 2), h + cap / 2, 0));
    g.add(box(t + 0.06, h, 0.07, dark, side * (w / 2 - t / 2), h / 2, d / 2 - 0.02));
  }
  // The sign's board stands on the beam's cap.
  const board = { w: 1.3, h: 0.4, d: 0.06 };
  const signY = h + cap + board.h / 2 - 0.02;
  g.add(box(board.w, board.h, board.d, dark, 0, signY, d / 2 - t / 2));
  // The curtain's rod across the back wall, under a gold fringe of little tassels.
  const back = -d / 2 + t;
  const span = w - 2 * t - 0.08;
  const rod = mesh(new THREE.CylinderGeometry(0.02, 0.02, span + 0.06, 10), gold, 0, 2.08, back + 0.06);
  rod.rotation.z = Math.PI / 2;
  g.add(rod);
  g.add(box(span, 0.07, 0.03, gold, 0, 2.03, back + 0.085));
  for (let u = -span / 2 + 0.06; u <= span / 2 - 0.05; u += 0.12) g.add(mesh(new THREE.ConeGeometry(0.018, 0.06, 6), gold, u, 1.97, back + 0.09, false));
  return { trim: g, signY, board: board.d };
}

export function buildPhotoBooth(wallMat: THREE.Material): PhotoBoothModel & { colliders: Collider[] } {
  const { width: w, depth: d, height: h, wall: t, beam } = PHOTO_BOOTH;
  const group = new THREE.Group();
  group.name = 'photo-booth';

  // The three walls, in the floor's own wall material.
  const shell = new THREE.Group();
  const walls = inBoothFrame();
  walls.add(box(w, h, t, wallMat, 0, h / 2, -d / 2 + t / 2));
  for (const side of [-1, 1]) walls.add(box(t, h, d, wallMat, side * (w / 2 - t / 2), h / 2, 0));
  shell.add(walls);
  // Everything else that never moves, by color: the trim, the camera's body and the rug.
  const decor = new THREE.Group();
  const { trim: wood, signY, board } = trim();
  const body = cameraBody();
  decor.add(wood, body);
  const rug = model('prop-rugRound');
  if (rug) {
    // Kenney's rug, its middle moved to its own origin, as wide as the rug's spot.
    const inner = rug.scene;
    const bounds = new THREE.Box3().setFromObject(inner);
    const size = bounds.getSize(new THREE.Vector3());
    const centre = bounds.getCenter(new THREE.Vector3());
    inner.position.sub(new THREE.Vector3(centre.x, bounds.min.y, centre.z));
    const it = new THREE.Group();
    it.add(inner);
    it.scale.setScalar((PHOTO_RUG.radius * 2) / Math.max(size.x, size.z, 0.01));
    it.position.set(PHOTO_RUG.at[0], 0.012, PHOTO_RUG.at[1]);
    paintModel(it, palette({ carpet: '#e9c46a', carpetDarker: '#c9a24a' }), false);
    decor.add(it);
  }
  group.add(mergeByMaterial(shell), mergeByColor(decor));
  // The boxes made here are merged now; the rug's geometry is the model's, shared with every copy, and stays.
  for (const made of [walls, wood, body]) made.traverse((o) => (o as THREE.Mesh).isMesh && (o as THREE.Mesh).geometry.dispose());

  // What lights up, each its own: the camera's flash, the bulbs, the white sheet; and the sign's words and the curtain.
  const flashMat = toonUnique('#f8f9fa');
  flashMat.emissive = new THREE.Color('#ffffff');
  flashMat.emissiveIntensity = 0.15;
  const flashAt = atCamera();
  flashAt.add(mesh(new THREE.BoxGeometry(0.1, 0.045, 0.035), flashMat, 0.07, 0.11, -0.03, false));
  group.add(flashAt);
  const lit = inBoothFrame();
  const sign = textPlane(tr('Photo booth'), { bg: WOOD_DARK, color: '#fff6e0', size: 56, border: '#f2cf91' });
  sign.scale.multiplyScalar(0.6);
  sign.position.set(0, signY, d / 2 - t / 2 + board / 2 + 0.004);
  const back = -d / 2 + t;
  const span = w - 2 * t - 0.08;
  const cloth = toonUnique(CURTAIN);
  cloth.side = THREE.DoubleSide;
  const curtain = new THREE.Mesh(pleats(span, 1.98), cloth);
  curtain.position.set(0, 2.0, back + 0.005);
  curtain.receiveShadow = true;
  const bulbMat = toonUnique('#fff3c4');
  bulbMat.emissive = new THREE.Color(BULB);
  bulbMat.emissiveIntensity = BULB_GLOW[0];
  const bulbs = Array.from({ length: 7 }, (_, i) => new THREE.SphereGeometry(0.035, 12, 8).translate(-0.9 + i * 0.3, (beam + h) / 2, d / 2 - t - 0.035));
  const bulbMesh = new THREE.Mesh(mergeGeometries(bulbs)!, bulbMat);
  for (const b of bulbs) b.dispose();
  const sheetMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, depthWrite: false });
  sheetMat.userData.outlineParameters = { visible: false };
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(span, 2.05), sheetMat);
  sheet.position.set(0, 1.03, back + 0.12);
  sheet.visible = false;
  lit.add(sign, curtain, bulbMesh, sheet);
  group.add(lit);

  const photos = buildPhotoWall();
  // In front of the frames, what a ray picks the wall of photos by when it misses a frame.
  const pick = new THREE.Mesh(new THREE.BoxGeometry(2.3, 1.4, 0.06), PICK);
  pick.position.set(0, 1.45, 0.03);
  photos.group.add(pick);
  group.add(photos.group);

  // Standing anywhere inside (its area, wherever you look), or by its opening or aiming at it: its hint says whether
  // you're in it, where E takes the picture. The wall's is out in front of its frames, clear of the booth's inside.
  const booth: Interactable = { kind: 'photobooth', x: PHOTO_RUG.at[0], z: PHOTO_RUG.at[1], radius: 1.35, area: { ...PHOTO_INSIDE } };
  const wall: Interactable = { kind: 'photowall', x: PHOTO_WALL_STAND[0], z: PHOTO_WALL_STAND[1], radius: 1 };
  for (const o of group.children) o.userData.interact = o === photos.group ? wall : booth;

  const colliders: Collider[] = PHOTO_BOXES.map(({ minX, maxX, minZ, maxZ, top }) => ({ minX, maxX, minZ, maxZ, top }));
  // The beam over the opening: over your head as you walk in, but what a camera behind you stops at (player/camera-collision.ts).
  const [ax, az] = boothPoint(-w / 2 + t, d / 2);
  const [bx, bz] = boothPoint(w / 2 - t, d / 2 - t);
  colliders.push({ minX: Math.min(ax, bx), maxX: Math.max(ax, bx), minZ: Math.min(az, bz), maxZ: Math.max(az, bz), bottom: beam, top: h });

  /** How long ago the flash went (s), counting up while it fades. */
  let flashed = Infinity;
  let level = BULB_GLOW[0];
  const white = new THREE.Color('#ffffff');
  const warm = new THREE.Color(BULB);
  const [fx, fz] = boothPoint(0, d / 2);
  return {
    group,
    colliders,
    booth,
    wall,
    photos,
    above: new THREE.Vector3(fx, h + 0.8, fz),
    shown: true,
    setCount(n) {
      level = BULB_GLOW[n] ?? BULB_GLOW[0];
      if (flashed > FLASH) bulbMat.emissiveIntensity = level;
    },
    flash() {
      flashed = 0;
      sheet.visible = true;
    },
    hideSheet() {
      const was = sheet.visible;
      sheet.visible = false;
      return () => void (sheet.visible = was);
    },
    update(_t, dt) {
      if (flashed > FLASH) return;
      flashed += dt;
      const k = Math.min(1, flashed / FLASH);
      // White and bright at once, then back to warm over the fade.
      bulbMat.emissive.copy(white).lerp(warm, k);
      bulbMat.emissiveIntensity = 2.4 * (1 - k) + level * k;
      flashMat.emissiveIntensity = 3 * (1 - k) + 0.15 * k;
      sheetMat.opacity = Math.max(0, 0.85 * (1 - flashed / SHEET));
      sheet.visible = flashed < SHEET;
    },
  };
}

/** The photo booth in the middle of the lobby: up where the floor's shape has it (shared/photo-booth.ts photoTable), and on every other floor hidden, out of the way, with nothing there to use. */
export const photoBooth: Fixture<'photoBooth'> = (site) => {
  const built = buildPhotoBooth(site.looks.wall);
  const placed = built.colliders.map((c) => ({ ...c }));
  return {
    group: built.group,
    colliders: built.colliders,
    interactables: [built.booth, built.wall],
    handle: { photoBooth: built },
    update: (t, dt) => built.update(t, dt),
    setTable(shape) {
      const on = !!shape?.photo;
      built.shown = on;
      built.group.visible = on;
      built.booth.off = built.wall.off = !on;
      built.colliders.forEach((c, i) => Object.assign(c, on ? placed[i] : AWAY));
    },
  };
};
