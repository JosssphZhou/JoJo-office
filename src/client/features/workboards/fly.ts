// A task that went live flies across the wall: its card comes off the in-progress whiteboard, swings out
// into the room in an arc, turning over on the way to show its shipped side, and is pressed onto its place on
// the shipped board. The card is a little two-sided 3D card in the scene for the length of the flight.
import * as THREE from 'three';
import type { WorkBoardKind, WorkCard } from '../../../shared/workboards';
import { BOARD_H, BOARD_W, CARD_H, CARD_W, drawCard } from './draw';

/** How long the flight takes. */
export const FLIGHT_MS = 2400;
/** How far out from the wall it swings, and how high over the line between the two places. */
const OUT = 0.6;
const RISE = 0.45;

/** A point on a board's face, its canvas pixels turned into the world. */
function onBoard(face: THREE.Mesh, px: { x: number; y: number }, out: number): THREE.Vector3 {
  const geo = face.geometry as THREE.PlaneGeometry;
  const { width, height } = geo.parameters;
  face.updateWorldMatrix(true, false);
  return face.localToWorld(new THREE.Vector3((px.x / BOARD_W - 0.5) * width, (0.5 - px.y / BOARD_H) * height, out));
}

/** One side of the flying card. */
function side(kind: WorkBoardKind, card: WorkCard, w: number, h: number): THREE.Mesh {
  const c = document.createElement('canvas');
  c.width = Math.round(CARD_W);
  c.height = Math.round(CARD_H);
  const g = c.getContext('2d')!;
  g.translate(c.width / 2, c.height / 2);
  drawCard(g, kind, card);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
}

const ease = (t: number) => (1 - Math.cos(Math.PI * t)) / 2;
const clamp01 = (t: number) => Math.max(0, Math.min(1, t));

export interface Flight {
  /** Moves the card to where it is at `now`; false once it has landed (and is gone from the scene). */
  step(now: number): boolean;
  stop(): void;
}

/** Starts the flight of `card` from `from` (canvas pixels on the in-progress board) to `to` (on the shipped board). */
export function fly(scene: THREE.Scene, start: { face: THREE.Mesh; at: { x: number; y: number } }, end: { face: THREE.Mesh; at: { x: number; y: number } }, doing: WorkCard, shipped: WorkCard, now: number): Flight {
  const width = (start.face.geometry as THREE.PlaneGeometry).parameters.width;
  const w = (CARD_W / BOARD_W) * width;
  const h = w * (CARD_H / CARD_W);
  const group = new THREE.Group();
  const front = side('doing', doing, w, h);
  const back = side('shipped', shipped, w, h);
  back.rotation.y = Math.PI;
  group.add(front, back);
  const facing = new THREE.Quaternion();
  start.face.getWorldQuaternion(facing);
  const a = onBoard(start.face, start.at, 0.03);
  const a2 = onBoard(start.face, start.at, OUT);
  const b = onBoard(end.face, end.at, 0.03);
  const b2 = onBoard(end.face, end.at, OUT);
  const normal = a2.clone().sub(a).normalize();
  scene.add(group);
  const spin = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const begun = now;
  let done = false;
  const stop = () => {
    if (done) return;
    done = true;
    scene.remove(group);
    for (const m of [front, back]) {
      m.geometry.dispose();
      const mat = m.material as THREE.MeshBasicMaterial;
      mat.map?.dispose();
      mat.dispose();
    }
  };
  return {
    stop,
    step(t: number) {
      if (done) return false;
      const k = clamp01((t - begun) / FLIGHT_MS);
      // Three parts: off the wall (to 18%), across in an arc turning over (to 82%), onto the other board.
      const off = clamp01(k / 0.18);
      const across = ease(clamp01((k - 0.18) / 0.64));
      const on = clamp01((k - 0.82) / 0.18);
      const p = new THREE.Vector3();
      if (k < 0.18) p.lerpVectors(a, a2, ease(off));
      else if (k < 0.82) {
        p.lerpVectors(a2, b2, across);
        p.y += Math.sin(Math.PI * across) * RISE;
        p.addScaledVector(normal, Math.sin(Math.PI * across) * 0.25);
      } else p.lerpVectors(b2, b, ease(on));
      group.position.copy(p);
      // A whole half-turn about the upright as it crosses, a little rock either way, and a lean into the arc.
      const turn = Math.PI * across;
      spin.setFromAxisAngle(up, turn);
      group.quaternion.copy(facing).multiply(spin);
      group.rotateZ(Math.sin(Math.PI * across) * -0.22 + (k < 0.18 ? Math.sin(off * Math.PI) * 0.06 : 0));
      // Bigger out in the room, back to the board's own size as it lands, with a little squash on the press.
      const s = k < 0.18 ? 1 + 0.12 * off : k < 0.82 ? 1.12 + 0.1 * Math.sin(Math.PI * across) : 1.12 - 0.12 * on + (on > 0.85 ? -0.04 * Math.sin(((on - 0.85) / 0.15) * Math.PI) : 0);
      group.scale.setScalar(s);
      if (k >= 1) {
        stop();
        return false;
      }
      return true;
    },
  };
}
