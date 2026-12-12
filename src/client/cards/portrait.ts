// A card's portrait (shared/level-cards.ts): a pixel picture of a person from the chest up, standing in the window
// in place of the figure, like a cut-out on a stand. Flat, but a few layers thick, so turned it shows a dark edge
// the shape of the person; its pixels stay square. It is drawn to the scale its card says: that many of its pixels
// across the window (PORTRAIT_WIDTH unless the card says otherwise), its top at the window's top, its middle on the
// window's middle. Pixels past the window on the sides and below are hidden behind the face, and show as the card
// turns rather than an edge.
import * as THREE from 'three';
import { LEVEL_CARD_PHOTOS } from '../../shared/level-cards';
import { WINDOW_H, WINDOW_W, type Avatar } from './interior';

/** How many layers make up the cut-out's thickness, and how thick it is, in card widths. */
const LAYERS = 8;
const THICK = 0.012;
/** How far it may turn against the card, in radians: a flat picture turns less than a figure. */
const REACH = 0.3;

/** The portrait in `name`, or null when it could not be read. */
export async function readPortrait(name: string): Promise<HTMLImageElement | null> {
  const image = new Image();
  image.src = LEVEL_CARD_PHOTOS + name;
  try {
    await image.decode();
    return image;
  } catch {
    return null;
  }
}

/** `picture` standing in the window, `across` of its pixels the window's width. */
export function portraitStandee(picture: HTMLImageElement, across: number): Avatar {
  const texture = new THREE.Texture(picture);
  texture.needsUpdate = true;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  const unit = WINDOW_W / across;
  const w = picture.width * unit;
  const h = picture.height * unit;
  const geometry = new THREE.PlaneGeometry(w, h);
  // Its top at the window's top: the window's middle is where it stands (interior.ts).
  geometry.translate(0, WINDOW_H / 2 - h / 2, 0);
  const face = new THREE.MeshBasicMaterial({ map: texture, alphaTest: 0.5 });
  const edge = new THREE.MeshBasicMaterial({ map: texture, color: '#2a1f40', alphaTest: 0.5 });
  const group = new THREE.Group();
  for (let i = LAYERS - 1; i >= 0; i--) {
    const layer = new THREE.Mesh(geometry, i ? edge : face);
    layer.position.z = (-THICK * i) / (LAYERS - 1);
    group.add(layer);
  }
  return {
    object: group,
    reach: REACH,
    crisp: true,
    dispose() {
      geometry.dispose();
      face.dispose();
      edge.dispose();
      texture.dispose();
    },
  };
}
