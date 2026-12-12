import * as THREE from 'three';
import { SHOWCASE } from '../../../shared/layout';
import { SHOWCASE_PRODUCTS } from './products';
import { sceneFont, sceneText } from '../../world/scene-text';
import { mesh, roundedBox, toon } from '../../world/toon';
import type { Fixture } from '../../world/office/fixture';

// The lobby gallery replaces the work boards on the north wall. Each picture has a walnut frame,
// a cream mat, a picture light and a brass name plate. See images/SOURCES.md for the renders.

const WALNUT = '#5e3b22';
const MAT = '#fffaf0';
const BRASS = '#d4a017';
const BRASS_DARK = '#b8801a';
/** The mat round the picture, and the frame round the mat, in meters. */
const MAT_W = 0.14;
const FRAME_W = 0.12;
/** The name plate, in meters, and its canvas in pixels per meter. */
const PLATE = { width: 1.6, height: 0.4 };
const PLATE_PX = 320;

/** The brass name plate's face: the name, big, on brushed brass, in a walnut rim. */
function plateTexture(name: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = PLATE.width * PLATE_PX;
  c.height = PLATE.height * PLATE_PX;
  const g = c.getContext('2d')!;
  const brass = g.createLinearGradient(0, 0, 0, c.height);
  brass.addColorStop(0, '#f6d365');
  brass.addColorStop(0.5, '#e0a82e');
  brass.addColorStop(1, '#b8801a');
  g.fillStyle = WALNUT;
  g.beginPath();
  g.roundRect(0, 0, c.width, c.height, 26);
  g.fill();
  g.fillStyle = brass;
  g.beginPath();
  g.roundRect(9, 9, c.width - 18, c.height - 18, 20);
  g.fill();
  g.fillStyle = '#4a2c12';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = sceneFont(700, 76);
  sceneText(g, name, c.width / 2, c.height / 2 + 4, c.width - 60);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** One framed picture, facing +z with its middle at the origin. */
function framed(name: string, url: string): THREE.Group {
  const g = new THREE.Group();
  const { width, height } = SHOWCASE.picture;
  const matW = width + MAT_W * 2;
  const matH = height + MAT_W * 2;
  const frame = mesh(roundedBox(matW + FRAME_W * 2, 0.08, matH + FRAME_W * 2, 0.04), toon(WALNUT), 0, 0, 0.04);
  frame.rotation.x = Math.PI / 2;
  g.add(frame);
  g.add(mesh(new THREE.PlaneGeometry(matW, matH), toon(MAT), 0, 0, 0.081, false));
  const picture = new THREE.MeshBasicMaterial({ color: MAT, toneMapped: false });
  new THREE.TextureLoader().load(url, (texture) => {
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    picture.map = texture;
    picture.color.set('#ffffff');
    picture.needsUpdate = true;
  });
  g.add(mesh(new THREE.PlaneGeometry(width, height), picture, 0, 0, 0.083, false));

  // The name plate, on the frame's bottom rail and hanging below it.
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(PLATE.width, PLATE.height), new THREE.MeshBasicMaterial({ map: plateTexture(name), toneMapped: false }));
  plate.position.set(0, -(matH / 2 + FRAME_W / 2), 0.1);
  g.add(plate);

  // The picture light: a brass bar on an arm out from the wall over the frame.
  const top = matH / 2 + FRAME_W;
  g.add(mesh(new THREE.BoxGeometry(0.06, 0.26, 0.06), toon(BRASS_DARK), 0, top + 0.13, 0.03, false));
  const arm = mesh(new THREE.BoxGeometry(0.05, 0.05, 0.3), toon(BRASS_DARK), 0, top + 0.26, 0.15, false);
  g.add(arm);
  const bar = mesh(new THREE.CylinderGeometry(0.05, 0.05, 2, 12), toon(BRASS), 0, top + 0.22, 0.3, false);
  bar.rotation.z = Math.PI / 2;
  g.add(bar);
  return g;
}

export interface ShowcaseWall {
  /** The four framed pictures: the lobby hangs them, other floors don't (index.ts). */
  group: THREE.Group;
}

declare module '../../world/types' {
  interface OfficeHandles {
    /** The lobby's showcase wall, on the north wall (features/showcase-wall). */
    showcase: ShowcaseWall;
  }
}

/** The showcase wall, one picture in each of the north wall's four boards' places, put away until the lobby shows it. */
export const showcaseWall: Fixture<'showcase'> = () => {
  const group = new THREE.Group();
  group.visible = false;
  SHOWCASE_PRODUCTS.forEach((p, i) => {
    const picture = framed(p.name(), p.url);
    picture.position.set(SHOWCASE.xs[i], SHOWCASE.y, SHOWCASE.z);
    group.add(picture);
  });
  return { group, handle: { showcase: { group } } };
};
