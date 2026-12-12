import { tr } from '../../i18n';
import * as THREE from 'three';
import { THANKS_WALL } from '../../../shared/thanks';
import { fitLine, mesh, roundedBox, sceneFont, toon } from '../../world/toon';
import { SCENE } from '../../world/scene-text';
import { SCENE_WEIGHT } from '../../world/scene-type';
import type { Interactable } from '../../world/types';
import type { Fixture } from '../../world/office/fixture';
import { THANKS } from './list';

// The thanks wall: a dark board with thickness on the lounge's east wall, drawn the way the boards' and rooms'
// signs are (SCENE.sign with its darker side showing, white letters), with 「致谢」 on top and a line for each
// project the office is built on: its name and who made it, and under them what it gave. E at it opens the list
// with links (ui.ts). It is there in the lobby only (see index.ts).

/** Canvas pixels per meter of board (before PX_RATIO), and the canvas pixels drawn per one of them. */
const PER_M = 440;
const PX_RATIO = 2;

/** The colors on the board: white for names and the title, cream for what each gave, a muted tan for who made it. */
const INK = '#ffffff';
const WHAT = '#f6e3c6';
const BY = '#d2b393';
const RULE = 'rgba(255, 255, 255, 0.14)';

/** Paints the board's face: the plate, the title, and a row per project. */
function paint(c: HTMLCanvasElement) {
  const W = Math.round(THANKS_WALL.width * PER_M);
  const H = Math.round(THANKS_WALL.height * PER_M);
  c.width = W * PX_RATIO;
  c.height = H * PX_RATIO;
  const g = c.getContext('2d')!;
  g.scale(PX_RATIO, PX_RATIO);
  // The plate: the sign color, lighter over its top, with a faint rim inside the edge (scene-label.ts's plate).
  g.fillStyle = SCENE.sign;
  g.fillRect(0, 0, W, H);
  const light = g.createLinearGradient(0, 0, 0, H);
  light.addColorStop(0, 'rgba(255, 255, 255, 0.09)');
  light.addColorStop(1, 'rgba(255, 255, 255, 0)');
  g.fillStyle = light;
  g.fillRect(0, 0, W, H);
  g.beginPath();
  g.roundRect(9, 9, W - 18, H - 18, 14);
  g.lineWidth = 3;
  g.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  g.stroke();

  const pad = 34;
  const inner = W - 2 * pad;
  const widthAt = (weight: number) => (px: number) => (t: string) => ((g.font = sceneFont(weight, px)), g.measureText(t).width);
  g.textBaseline = 'alphabetic';
  g.fillStyle = INK;
  g.textAlign = 'center';
  g.font = sceneFont(SCENE_WEIGHT.title, 76);
  g.fillText(tr("Thanks"), W / 2, 118);
  g.fillStyle = RULE;
  g.fillRect(pad, 150, inner, 3);

  const top = 168;
  const rowH = (H - top - 26) / THANKS.length;
  THANKS.forEach((t, i) => {
    const y = top + i * rowH;
    if (i) {
      g.fillStyle = RULE;
      g.fillRect(pad + 6, y, inner - 12, 2);
    }
    // Who made it, on the right; the name takes what's left of the line.
    const by = fitLine(widthAt(SCENE_WEIGHT.body), t.by, inner * 0.6, 27, 20);
    g.font = sceneFont(SCENE_WEIGHT.body, by.size);
    const byW = g.measureText(by.text).width;
    g.textAlign = 'right';
    g.fillStyle = BY;
    g.fillText(by.text, W - pad, y + 48);
    const name = fitLine(widthAt(SCENE_WEIGHT.title), t.name, inner - byW - 18, 40, 28);
    g.font = sceneFont(SCENE_WEIGHT.title, name.size);
    g.textAlign = 'left';
    g.fillStyle = INK;
    g.fillText(name.text, pad, y + 48);
    const what = fitLine(widthAt(SCENE_WEIGHT.body), t.what(), inner, 30, 22);
    g.font = sceneFont(SCENE_WEIGHT.body, what.size);
    g.fillStyle = WHAT;
    g.fillText(what.text, pad, y + 92);
  });
}

export interface ThanksWall {
  group: THREE.Group;
  /** Walk up and press E. Put away (`off`) on the floors it isn't on. */
  interactable: Interactable;
}

export function buildThanksWall(): ThanksWall {
  const { x, z, y, width: W, height: H, depth: D, stand } = THANKS_WALL;
  // Built facing +z, its back against z = 0, then turned to face into the room (-x) off the east wall.
  const group = new THREE.Group();
  group.add(mesh(roundedBox(W, H, D, 0.05), toon(SCENE.signSide), 0, 0, D / 2, false));
  const canvas = document.createElement('canvas');
  paint(canvas);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const face = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.03, H - 0.03), new THREE.MeshBasicMaterial({ map: tex }));
  face.position.z = D + 0.003;
  group.add(face);
  // Drawn before the font has come in, the names would keep the fallback face: paint again once it has.
  void Promise.all([document.fonts.load(sceneFont(SCENE_WEIGHT.title, 40)), document.fonts.load(sceneFont(SCENE_WEIGHT.body, 30))])
    .then(() => document.fonts.ready)
    .then(() => {
      paint(canvas);
      tex.needsUpdate = true;
    })
    .catch(() => {});
  group.position.set(x - 0.01, y, z);
  group.rotation.y = -Math.PI / 2;
  const interactable: Interactable = { kind: 'thanks', x: x - stand, z, radius: 1.6 };
  group.userData.interact = interactable;
  return { group, interactable };
}

declare module '../../world/types' {
  interface OfficeHandles {
    /** The thanks wall in the lounge, shown in the lobby only. */
    thanksWall: ThanksWall;
  }
}

/** The thanks wall, on the east wall between the services board and the TV. */
export const thanksWall: Fixture<'thanksWall'> = (site) => {
  const built = buildThanksWall();
  site.wall('east', THANKS_WALL.z, THANKS_WALL.y, THANKS_WALL.width + 0.1, THANKS_WALL.height + 0.1);
  return { group: built.group, interactables: [built.interactable], handle: { thanksWall: built } };
};
