// The four north-wall titles share one size and type size: cream paper pinned to the top rail,
// with each face in front of its board frame. See world/office/room.ts and features/whiteboard/world.ts.
import * as THREE from 'three';
import { BOARDS } from '../../shared/layout';
import { SCENE, fillRuns, measureRuns, runsOf, sceneFont } from './scene-text';
import { SCENE_WEIGHT } from './scene-type';
import { mesh, toon } from './toon';

/** The face every title has, in meters, whichever board it is over. */
const FACE = { width: 1.7, height: 0.48 } as const;
/** Clear space either side of the words on that face. */
const SIDE = 0.14;
/** The tallest the words get: a Chinese character this high reads from across the room. */
const LETTER = 0.3;
/** Canvas pixels per meter of face. */
const PPM = 640;
/** The line all four titles stand on: the top of the three boards' frames (the whiteboard's is a little lower). */
const LINE = BOARDS.issues.y + BOARDS.issues.height / 2 + 0.15;

/** The one type size every title is drawn at: the biggest that the longest of `all` fits on the face at. */
function letterPx(all: readonly string[]): number {
  const g = document.createElement('canvas').getContext('2d')!;
  let px = Math.round(LETTER * PPM);
  const room = (FACE.width - SIDE * 2) * PPM;
  for (; px > 40; px -= 4) {
    g.font = sceneFont(SCENE_WEIGHT.title, px);
    if (all.every((t) => measureRuns(g, runsOf(t)) <= room)) break;
  }
  return px;
}

/** Cream paper with the name tags' cocoa border and dark lettering. */
function lettering(text: string, px: number): THREE.Mesh {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(FACE.width * PPM);
  canvas.height = Math.round(FACE.height * PPM);
  const g = canvas.getContext('2d')!;
  const w = canvas.width;
  const h = canvas.height;
  const r = h * 0.12;
  g.fillStyle = 'rgba(74, 52, 38, 0.25)';
  g.beginPath();
  g.roundRect(10, 16, w - 16, h - 20, r);
  g.fill();
  g.fillStyle = SCENE.surface;
  g.beginPath();
  g.roundRect(6, 6, w - 16, h - 20, r);
  g.fill();
  g.lineWidth = 7;
  g.strokeStyle = SCENE.cocoa;
  g.stroke();
  g.font = sceneFont(SCENE_WEIGHT.title, px);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const runs = runsOf(text);
  g.fillStyle = SCENE.ink;
  fillRuns(g, runs, canvas.width / 2, canvas.height / 2 + px * 0.04);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(FACE.width, FACE.height), new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.05, toneMapped: false }));
  plane.userData.text = text;
  return plane;
}

/**
 * Board `text`'s title, for a group whose origin is the board's middle on the wall's face at the floor
 * (x along the wall, y up, +z out into the room). `front` is the frame's front distance from the wall;
 * `all` is every title on the wall, so they share a type size.
 */
export function boardTitle(text: string, all: readonly string[], front: number): THREE.Group {
  const group = new THREE.Group();
  // Every title's middle is at one height along the wall, whatever its frame's top is.
  const mid = LINE + FACE.height / 2;
  const strip = lettering(text, letterPx(all));
  // Its foot over the boards' top rail, where it is pinned.
  strip.position.set(0, mid - 0.09, front + 0.006);
  strip.rotation.z = -0.012;
  group.add(strip);
  for (const [side, color] of [[-1, SCENE.berry], [1, SCENE.sky]] as const) {
    const pin = mesh(new THREE.SphereGeometry(0.035, 10, 8), toon(color), side * (FACE.width / 2 - 0.12), strip.position.y - FACE.height / 2 + 0.055, front + 0.03, false);
    group.add(pin);
  }
  return group;
}
