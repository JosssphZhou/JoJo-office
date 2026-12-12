// The card's body: a rounded rectangle with some thickness, its edge rounded over like a real card's, one
// unit wide and 1.4 tall. Each vertex says which part it is on (aPart: 0 the front, 1 the back, 0.5 the edge),
// so one material (holo.ts) can wear the face on the front, the back on the back, and the frame round the edge.
import * as THREE from 'three';
import { CARD_H, CARD_W, OUTER_RADIUS } from './face';

export const WIDTH = 1;
export const HEIGHT = (WIDTH * CARD_H) / CARD_W;
export const THICKNESS = 0.016;
const RADIUS = (WIDTH * OUTER_RADIUS) / CARD_W;
/** How far the rounded edge bulges past the faces, and how finely corners and edge are cut. */
const BULGE = 0.005;
const CORNER_STEPS = 14;
const EDGE_STEPS = 8;

/** The outline inset by `inset`, counterclockwise from the right edge's bottom, with each point's outward normal. */
function outline(inset: number): { p: THREE.Vector2; n: THREE.Vector2 }[] {
  const r = RADIUS - inset;
  const hw = WIDTH / 2 - RADIUS;
  const hh = HEIGHT / 2 - RADIUS;
  const out: { p: THREE.Vector2; n: THREE.Vector2 }[] = [];
  for (const [cx, cy, from] of [[hw, -hh, -0.5], [hw, hh, 0], [-hw, hh, 0.5], [-hw, -hh, 1]] as const) {
    for (let i = 0; i <= CORNER_STEPS; i++) {
      const a = (from + (i / CORNER_STEPS) * 0.5) * Math.PI;
      const n = new THREE.Vector2(Math.cos(a), Math.sin(a));
      out.push({ p: new THREE.Vector2(cx + n.x * r, cy + n.y * r), n });
    }
  }
  return out;
}

export function cardGeometry(): THREE.BufferGeometry {
  const ring = outline(BULGE);
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const part: number[] = [];
  const index: number[] = [];
  const u = (x: number) => x / WIDTH + 0.5;
  const v = (y: number) => y / HEIGHT + 0.5;
  const vertex = (x: number, y: number, z: number, nx: number, ny: number, nz: number, s: number, t: number, which: number) => {
    pos.push(x, y, z);
    nor.push(nx, ny, nz);
    uv.push(s, t);
    part.push(which);
    return pos.length / 3 - 1;
  };
  // The two faces, each a fan from its middle. The back's picture is mirrored, so it reads the right way round.
  for (const [z, nz, which] of [[THICKNESS / 2, 1, 0], [-THICKNESS / 2, -1, 1]] as const) {
    const mid = vertex(0, 0, z, 0, 0, nz, 0.5, 0.5, which);
    const first = pos.length / 3;
    for (const { p } of ring) vertex(p.x, p.y, z, 0, 0, nz, which ? 1 - u(p.x) : u(p.x), v(p.y), which);
    for (let i = 0; i < ring.length; i++) {
      const a = first + i;
      const b = first + ((i + 1) % ring.length);
      if (nz > 0) index.push(mid, a, b);
      else index.push(mid, b, a);
    }
  }
  // The edge: half an ellipse round from the front to the back, the frame's color all the way.
  const rows = EDGE_STEPS + 1;
  const start = pos.length / 3;
  for (const { p, n } of ring) {
    for (let k = 0; k < rows; k++) {
      const a = Math.PI / 2 - (k / EDGE_STEPS) * Math.PI;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const nn = new THREE.Vector3(n.x * (c / BULGE), n.y * (c / BULGE), s / (THICKNESS / 2)).normalize();
      vertex(p.x + n.x * BULGE * c, p.y + n.y * BULGE * c, (THICKNESS / 2) * s, nn.x, nn.y, nn.z, u(p.x), v(p.y), 0.5);
    }
  }
  for (let i = 0; i < ring.length; i++) {
    const a = start + i * rows;
    const b = start + ((i + 1) % ring.length) * rows;
    for (let k = 0; k < EDGE_STEPS; k++) index.push(a + k, a + k + 1, b + k, b + k, a + k + 1, b + k + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 1));
  g.setIndex(index);
  g.computeBoundingSphere();
  return g;
}
