import * as THREE from 'three';
import { PHOTO_CAMERA } from '../../../shared/photo-booth';
import type { Stage } from '../../core/scene';
import { tr } from '../../i18n';
import type { Person } from '../../world/character';
import { sceneFont } from '../../world/scene-text';

// The picture the booth's camera takes (shared/photo-booth.ts PHOTO_CAMERA), on the boss's page: the office drawn from
// the camera under the beam, the way the page draws it (toon outline and all), without the words floating over heads,
// and with you whole in it however you're looking about. It's drawn twice as big and shrunk, for smooth edges, then
// framed like an instant photo: a cream border, deeper along the bottom, with when it was taken on the left and where
// on the right. No names on it.

/** How many times bigger the picture is drawn than it's kept. */
const OVER = 2;
const W = PHOTO_CAMERA.width;
const H = PHOTO_CAMERA.height;
/** The border: the sides and the top, and the bottom with the words on it. */
const SIDE = Math.round(W * 0.08);
const FOOT = Math.round(H * 0.2);
const PAPER = '#fbf6ec';
const INK = '#7a5a45';

const pad = (n: number) => String(n).padStart(2, '0');
/** When, as the bottom of the photo says it: 「2026-10-06 14:32」, by this computer's clock. */
const stamp = (at: Date) => `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())} ${pad(at.getHours())}:${pad(at.getMinutes())}`;

/** How near the camera sees from (m): past its own lens, which sits right in front of where the picture is taken from. */
const NEAR = 0.25;

export class Photographer {
  private readonly camera = new THREE.PerspectiveCamera(PHOTO_CAMERA.fov, W / H, NEAR, 80);
  private target: THREE.WebGLRenderTarget | null = null;

  constructor(
    private readonly stage: Stage,
    private readonly me: Person,
  ) {
    this.camera.position.set(...PHOTO_CAMERA.at);
    this.camera.lookAt(...PHOTO_CAMERA.look);
    this.camera.updateMatrixWorld();
  }

  /** What the booth's camera sees now, framed, as a PNG. `hide` puts away what isn't for the photo, and gives what puts it back. */
  async take(hide: () => () => void, at = new Date()): Promise<Blob> {
    const framed = frame(this.draw(hide), at);
    return new Promise((resolve, reject) => framed.toBlob((png) => (png ? resolve(png) : reject(new Error('no picture'))), 'image/png'));
  }

  /** The office from the booth's camera, now: a canvas OVER times the photo's size. */
  private draw(hide: () => () => void): HTMLCanvasElement {
    const { renderer, scene, effect } = this.stage;
    const [w, h] = [W * OVER, H * OVER];
    if (!this.target) {
      this.target = new THREE.WebGLRenderTarget(w, h);
      this.target.texture.colorSpace = THREE.SRGBColorSpace;
    }
    const undo: (() => void)[] = [hide()];
    // Words in the air (names over heads, bubbles, the countdown) don't come out in a photo.
    scene.traverse((o) => {
      if ((o as THREE.Sprite).isSprite && o.visible) {
        o.visible = false;
        undo.push(() => void (o.visible = true));
      }
    });
    // You as everyone else sees you, whole: in first person your body is stood back and slimmed under the camera, and
    // in third it's hidden with the camera at your head (see FirstPersonBody and moveMe in core/loop.ts).
    const { root, body, torso, legL, legR } = this.me.rig;
    const was = { shown: root.visible, bx: body.position.x, bz: body.position.z, sx: torso.scale.x, sz: torso.scale.z, l: legL.position.z, r: legR.position.z };
    root.visible = true;
    body.position.x = body.position.z = 0;
    torso.scale.x = torso.scale.z = 1;
    legL.position.z = legR.position.z = 0;
    undo.push(() => {
      root.visible = was.shown;
      body.position.x = was.bx;
      body.position.z = was.bz;
      torso.scale.x = was.sx;
      torso.scale.z = was.sz;
      legL.position.z = was.l;
      legR.position.z = was.r;
    });
    const pixels = new Uint8Array(w * h * 4);
    const before = { target: renderer.getRenderTarget(), shadows: renderer.shadowMap.autoUpdate };
    try {
      scene.updateMatrixWorld();
      renderer.setRenderTarget(this.target);
      // This frame's shadows, as they are: not drawn again for a second camera.
      renderer.shadowMap.autoUpdate = false;
      renderer.clear();
      effect.render(scene, this.camera);
      renderer.readRenderTargetPixels(this.target, 0, 0, w, h, pixels);
    } finally {
      renderer.setRenderTarget(before.target);
      renderer.shadowMap.autoUpdate = before.shadows;
      for (const back of undo.reverse()) back();
    }
    // Upside down off the target: the first row read is the bottom one.
    const art = new ImageData(w, h);
    for (let y = 0; y < h; y++) art.data.set(pixels.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    canvas.getContext('2d')!.putImageData(art, 0, 0);
    return canvas;
  }
}

/**
 * The part of a picture `width` by `height` that is the photo: inside the border, for one of the booth's own (its size
 * is the print's), else all of it. The wall shows only that part, the frames round it being frame enough.
 */
export function photoPart(width: number, height: number): [x: number, y: number, w: number, h: number] {
  return width === W + 2 * SIDE && height === SIDE + H + FOOT ? [SIDE, SIDE, W, H] : [0, 0, width, height];
}

/** `picture` as an instant photo: shrunk to the photo's size on cream paper, when and where along the bottom. */
function frame(picture: HTMLCanvasElement, at: Date): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = W + 2 * SIDE;
  canvas.height = SIDE + H + FOOT;
  const g = canvas.getContext('2d')!;
  g.fillStyle = PAPER;
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.drawImage(picture, SIDE, SIDE, W, H);
  // A hairline round the print.
  g.strokeStyle = 'rgba(74, 52, 38, 0.2)';
  g.lineWidth = 2;
  g.strokeRect(SIDE - 1, SIDE - 1, W + 2, H + 2);
  g.fillStyle = INK;
  g.font = sceneFont(600, 36);
  g.textBaseline = 'middle';
  const y = SIDE + H + FOOT / 2;
  g.textAlign = 'left';
  g.fillText(stamp(at), SIDE, y);
  g.textAlign = 'right';
  g.fillText(tr('3D office lobby'), SIDE + W, y);
  return canvas;
}
