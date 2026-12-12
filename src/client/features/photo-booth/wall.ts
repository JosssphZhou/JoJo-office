import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PHOTOS_SHOWN, PHOTO_WALL } from '../../../shared/photo-booth';
import { toon } from '../../world/toon';
import { photoPart } from './picture';

// The wall of photos on the outside of the booth's east wall (shared/photo-booth.ts PHOTO_WALL): six wooden frames,
// two rows of three, framed the way the pictures people hang are (features/hanging), and the six newest photos in
// them, newest at the top on the left as you look at the wall. The frames are one mesh; the photos are one too, each
// a part of one picture (the wall's six painted side by side), so the whole wall is two draw calls.

/** The frames' wood, and the mat the photo sits on inside each. */
const FRAME_WOOD = '#c98b5a';
const MAT = '#fbf6ec';
/** How wide the frame's wood is round the photo, and how far it stands off the wall (as a hung picture's). */
const BORDER = 0.07;
const DEPTH = 0.05;
/** Each frame's picture, in pixels on the wall's picture: three across, two down. */
const CELL = { w: 512, h: 384 };

/** A wooden frame `w` by `h` outside, its middle at the origin, facing +z, its back on z = 0. */
function frameGeometry(w: number, h: number): THREE.BufferGeometry {
  const [ow, oh, iw, ih] = [w / 2, h / 2, w / 2 - BORDER, h / 2 - BORDER];
  const shape = new THREE.Shape().moveTo(-ow, -oh).lineTo(ow, -oh).lineTo(ow, oh).lineTo(-ow, oh).lineTo(-ow, -oh);
  shape.holes.push(new THREE.Path().moveTo(-iw, -ih).lineTo(-iw, ih).lineTo(iw, ih).lineTo(iw, -ih).lineTo(-iw, -ih));
  return new THREE.ExtrudeGeometry(shape, { depth: DEPTH, bevelEnabled: false });
}

/** Where frame `slot` hangs (0 the newest), on the wall's own face: its middle across (+x is the right as you look at it) and up. */
export function slotAt(slot: number): [x: number, y: number] {
  const col = slot % 3;
  const row = Math.floor(slot / 3);
  return [(col - 1) * PHOTO_WALL.across, PHOTO_WALL.rows[row]];
}

export interface PhotoWall {
  /** The frames and the photos in them, on the booth's east wall. */
  group: THREE.Group;
  /** The frames, and the photos: what a ray picks the wall by. */
  meshes: THREE.Mesh[];
  /** Puts `photos` in the frames, newest first: a picture each, or nothing yet (still loading, or none). */
  show(photos: readonly (CanvasImageSource | null)[]): void;
}

/** Paints one frame's picture: the photo filling it (without the print's border), or the bare mat. */
function paintCell(g: CanvasRenderingContext2D, col: number, row: number, photo: CanvasImageSource | null) {
  const [x, y] = [col * CELL.w, row * CELL.h];
  g.fillStyle = MAT;
  g.fillRect(x, y, CELL.w, CELL.h);
  if (!photo) {
    g.strokeStyle = 'rgba(122, 90, 69, 0.18)';
    g.lineWidth = 6;
    g.strokeRect(x + 28, y + 28, CELL.w - 56, CELL.h - 56);
    return;
  }
  const { width, height } = photo as { width: number; height: number };
  const [sx, sy, sw, sh] = photoPart(width, height);
  // As big as fits on the mat: a booth photo is 4 by 3, as the frame is, so it fills it.
  const k = Math.min(CELL.w / sw, CELL.h / sh);
  const [w, h] = [sw * k, sh * k];
  g.imageSmoothingQuality = 'high';
  g.drawImage(photo, sx, sy, sw, sh, x + (CELL.w - w) / 2, y + (CELL.h - h) / 2, w, h);
}

export function buildPhotoWall(): PhotoWall {
  const group = new THREE.Group();
  group.name = 'photo-wall';
  group.position.set(PHOTO_WALL.x, 0, PHOTO_WALL.z);
  group.rotation.y = PHOTO_WALL.rotY;
  const { w, h } = PHOTO_WALL.frame;
  const [pw, ph] = [w - 2 * BORDER, h - 2 * BORDER];

  const frames: THREE.BufferGeometry[] = [];
  const pictures: THREE.BufferGeometry[] = [];
  for (let slot = 0; slot < PHOTOS_SHOWN; slot++) {
    const [x, y] = slotAt(slot);
    frames.push(frameGeometry(w, h).translate(x, y, 0.004));
    // This frame's part of the wall's picture: column slot % 3, row slot / 3, counted from the picture's top left.
    const picture = new THREE.PlaneGeometry(pw, ph);
    const [col, row] = [slot % 3, Math.floor(slot / 3)];
    const uv = picture.attributes.uv;
    [
      [0, 1],
      [1, 1],
      [0, 0],
      [1, 0],
    ].forEach(([u, v], i) => uv.setXY(i, (col + u) / 3, 1 - (row + 1 - v) / 2));
    pictures.push(picture.translate(x, y, 0.004 + DEPTH * 0.35));
  }
  const frameMesh = new THREE.Mesh(mergeGeometries(frames)!, toon(FRAME_WOOD));
  frameMesh.castShadow = false;
  frameMesh.receiveShadow = true;
  for (const g of frames) g.dispose();

  const canvas = document.createElement('canvas');
  canvas.width = CELL.w * 3;
  canvas.height = CELL.h * 2;
  const g = canvas.getContext('2d')!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const material = new THREE.MeshBasicMaterial({ map: texture });
  // Flat, like a hung picture: the cartoon outline leaves it alone.
  material.userData.outlineParameters = { visible: false };
  const photoMesh = new THREE.Mesh(mergeGeometries(pictures)!, material);
  for (const p of pictures) p.dispose();
  group.add(frameMesh, photoMesh);

  const show = (photos: readonly (CanvasImageSource | null)[]) => {
    for (let slot = 0; slot < PHOTOS_SHOWN; slot++) paintCell(g, slot % 3, Math.floor(slot / 3), photos[slot] ?? null);
    texture.needsUpdate = true;
  };
  show([]);
  return { group, meshes: [frameMesh, photoMesh], show };
}
