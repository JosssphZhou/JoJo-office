import { tr } from '../../i18n';
import * as THREE from 'three';
import { LOFT, LOFT_WHITEBOARD, WALL_HEIGHT, WHITEBOARD } from '../../../shared/layout';
import { mesh, roundedBox, toon } from '../../world/toon';
import { SCENE_FONT, fillRuns, sceneText } from '../../world/scene-text';
import type { Interactable } from '../../world/types';
import type { Fixture } from '../../world/office/fixture';
import { northTitles } from '../../world/board-label';
import { boardTitle } from '../../world/board-title';

// The whiteboard: a whiteboard hung on the north wall beside the boards, with a marker tray along its
// bottom. Its face shows whatever everyone has drawn on it (see ui.ts), live. The boss's office upstairs has one
// of its own on the loft's east wall, for the boss's three things of the day (features/linear).

const ALU = '#aab4be';
/** The face's canvas, in pixels per meter. */
const PX = 512;
/** Clear space around a drawing on the face, in pixels. */
const PAD = 40;
const FONT = SCENE_FONT;

export interface WallWhiteboard {
  /** The board, its tray and its title. */
  group: THREE.Group;
  /** What it hangs from: the lobby takes the north wall's down (features/lobby-boards), whatever the board shows. */
  hanger: THREE.Group;
  /** Walk up and press E. */
  interactable: Interactable;
  /** Puts a drawing on the face (scaled to fit), or the "come and draw" note when there's none. */
  show(drawing: HTMLCanvasElement | null): void;
  /** How big a drawing fills the face, in pixels. */
  fit: { width: number; height: number };
  /** Puts a picture over the whole face, edge to edge (the Linear board, see features/linear). */
  cover(picture: HTMLCanvasElement): void;
}

/** How big a whiteboard is (its writing surface, whose middle is `y` up), where its face is and which way it faces (`rotY`, 0 = +z). */
interface Hung {
  x: number;
  y: number;
  z: number;
  rotY: number;
  width: number;
  height: number;
  /** The floor you stand on to use it, when that's not the office floor (the loft's). */
  floor?: number;
}

export function buildWhiteboard(at: Hung, kind: Interactable['kind'], title: string | null): WallWhiteboard {
  const { x, y, z, width, height, rotY } = at;
  const nx = Math.sin(rotY);
  const nz = Math.cos(rotY);
  const hanger = new THREE.Group();
  const group = new THREE.Group();
  hanger.add(group);
  // Flat against the wall, the way the boards beside it hang (see boards in world/office/room.ts).
  group.position.set(x + nx * 0.04, 0, z + nz * 0.04);
  group.rotation.y = rotY;
  const alu = toon(ALU);
  const bottom = y - height / 2;

  // The writing surface in its aluminium frame.
  const frame = mesh(roundedBox(width + 0.14, 0.07, height + 0.14, 0.04), alu, 0, y, 0);
  frame.rotation.x = Math.PI / 2;
  group.add(frame);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * PX);
  canvas.height = Math.round(height * PX);
  const g = canvas.getContext('2d')!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const face = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ map: texture, toneMapped: false }));
  face.position.set(0, y, 0.04);
  group.add(face);

  // The marker tray, with markers and an eraser in it.
  const trayY = bottom - 0.1;
  group.add(mesh(roundedBox(width * 0.55, 0.04, 0.14, 0.02), alu, 0, trayY, 0.09));
  group.add(mesh(new THREE.BoxGeometry(width * 0.55, 0.05, 0.015), alu, 0, trayY + 0.03, 0.155, false));
  ['#2b2d42', '#ef476f', '#118ab2', '#06d6a0'].forEach((color, i) => {
    const marker = new THREE.Group();
    marker.add(mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.13, 8), toon('#f8f9fa'), 0, 0, 0, false));
    marker.add(mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.045, 8), toon(color), 0, 0.085, 0, false));
    marker.rotation.z = Math.PI / 2 + (i % 2 ? 0.08 : -0.06);
    marker.position.set(-0.55 + i * 0.2, trayY + 0.04, 0.1);
    group.add(marker);
  });
  group.add(mesh(roundedBox(0.2, 0.06, 0.08, 0.02), toon('#ffd166'), 0.62, trayY + 0.05, 0.09, false));
  const eraserFelt = mesh(new THREE.BoxGeometry(0.19, 0.015, 0.075), toon('#6c757d'), 0.62, trayY + 0.015, 0.09, false);
  group.add(eraserFelt);

  if (title !== null) {
    // The shared north-wall title's origin is the wall's face, 0.12 behind this group's origin.
    const paper = boardTitle(title, northTitles(), 0.155);
    paper.position.z = -0.12;
    group.add(paper);
  }

  // You use it from in front, as you do the boards beside it.
  const interactable: Interactable = { kind, x: x + nx * 1.6, z: z + nz * 1.6, radius: 2.4, ...(at.floor ? { y: at.floor } : {}) };
  group.userData.interact = interactable;

  const show = (drawing: HTMLCanvasElement | null) => {
    const W = canvas.width;
    const H = canvas.height;
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, W, H);
    // A faint shine across the top corner, so it reads as a glossy board from across the room.
    const shine = g.createLinearGradient(0, 0, W * 0.5, H * 0.6);
    shine.addColorStop(0, 'rgba(210, 225, 240, 0.55)');
    shine.addColorStop(1, 'rgba(210, 225, 240, 0)');
    g.fillStyle = shine;
    g.fillRect(0, 0, W, H);
    if (drawing) {
      const s = Math.min((W - PAD * 2) / drawing.width, (H - PAD * 2) / drawing.height);
      const w = drawing.width * s;
      const h = drawing.height * s;
      g.drawImage(drawing, (W - w) / 2, (H - h) / 2, w, h);
    } else {
      g.fillStyle = '#b8c0c8';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = `700 120px ${FONT}`;
      sceneText(g, tr("Draw together ✏️"), W / 2, H / 2 - 70);
      g.font = `600 64px ${FONT}`;
      fillRuns(g, [{ key: 'E' }, { text: tr('Draw') }], W / 2, H / 2 + 70);
    }
    texture.needsUpdate = true;
  };
  show(null);

  const cover = (picture: HTMLCanvasElement) => {
    g.drawImage(picture, 0, 0, canvas.width, canvas.height);
    texture.needsUpdate = true;
  };

  return { group, hanger, interactable, show, cover, fit: { width: canvas.width - PAD * 2, height: canvas.height - PAD * 2 } };
}

declare module '../../world/types' {
  interface OfficeHandles {
    /** The whiteboard on the north wall everyone draws on together. */
    whiteboard: WallWhiteboard;
    /** The whiteboard in the boss's office upstairs, with the boss's three things of the day on it (features/linear). */
    loftWhiteboard: WallWhiteboard;
  }
}

/** The whiteboard, on the north wall west of the Issues board. */
export const whiteboard: Fixture<'whiteboard'> = (site) => {
  const built = buildWhiteboard({ ...WHITEBOARD, rotY: 0 }, 'whiteboard', tr('Whiteboard'));
  const { x, y, width, height } = WHITEBOARD;
  // The board, its tray and its paper title: nothing else is hung on the wall there.
  site.wall('north', x, y + 0.1, width + 0.3, height + 0.7);
  // Keep wall decorations clear above the board, as for the other north-wall boards.
  site.wall('north', x, (y + height / 2 + WALL_HEIGHT) / 2, width + 0.3, WALL_HEIGHT - y - height / 2);
  return { group: built.hanger, interactables: [built.interactable], handle: { whiteboard: built } };
};

/** The boss's whiteboard, on the loft's east wall over the guest chairs, facing into the boss's office. Hung only while it has the day's three things to show (features/linear). */
export const loftWhiteboard: Fixture<'loftWhiteboard'> = (site) => {
  const built = buildWhiteboard({ ...LOFT_WHITEBOARD, rotY: -Math.PI / 2, floor: LOFT.y }, 'todayboard', null);
  const { y, z, width, height } = LOFT_WHITEBOARD;
  built.hanger.visible = false;
  site.wall('east', z, y - 0.05, width + 0.3, height + 0.5);
  return { group: built.hanger, interactables: [built.interactable], handle: { loftWhiteboard: built } };
};
