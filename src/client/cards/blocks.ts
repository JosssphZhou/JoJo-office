// The figure standing in the card's window when the boss has one (shared/card-figures.ts): boxes of pixels, solid,
// so it has its depth as it turns and floats (interior.ts). It is the figure's own pixels with hard edges, as pixel
// art is: one color to each side of a box, the top a step lighter and the other sides a step darker, never lit, so
// every side keeps its color whichever way it turns. The props a figure can hold are drawn here of boxes the same way.
import * as THREE from 'three';
import type { CardFigure, CardFigures, CardProp, FigureBox, FigureMark, Vec3 } from '../../shared/card-figures';
import type { LevelCard } from '../../shared/level-cards';
import { WINDOW_W, type Avatar } from './interior';

/** Painted pixels to a figure's pixel: the props' parts and the marks are placed this finely. */
const FINE = 4;
/** Room left round the figure's edges when it is fitted to the window, in its pixels. */
const EDGE = 0.3;

interface Solid extends FigureBox {
  /** Its own color on every side, as a lamp's glass is. */
  glow?: boolean;
  marks?: Omit<FigureMark, 'box'>[];
}

interface Prop {
  /** From the hand, in the figure's pixels. */
  boxes: Solid[];
  /** A lamp's beam: where it starts from the hand, how long it is, how wide at its start and at its end. */
  beam?: { at: Vec3; length: number; from: number; to: number; color: string };
}

const line = (y: number, w: number) => ({ at: [0.75, y] as [number, number], size: [w, 0.25] as [number, number], color: '#9a93ae' });

const PROPS: Record<CardProp, Prop> = {
  // The board, a sheet on it with three lines written, the clip at the top.
  clipboard: {
    boxes: [
      { at: [-1, -2.5, 0.25], size: [3.75, 5, 0.5], color: '#a8754f' },
      { at: [-0.5, -1.75, 0.75], size: [2.75, 3.75, 0.25], color: '#f4efe6', marks: [line(0.75, 1.5), line(1.5, 1.5), line(2.25, 1)] },
      { at: [0.25, -2.75, 0.5], size: [1.25, 0.75, 0.5], color: '#c4cad8' },
    ],
  },
  // A blue folder: its back with a tab up on the right, sheets showing over the front, the front.
  folder: {
    boxes: [
      { at: [-1, -1.5, 0.25], size: [4, 3.75, 0.25], color: '#4f6fc9' },
      { at: [1.25, -2.25, 0.25], size: [1.5, 0.75, 0.25], color: '#4f6fc9' },
      { at: [-0.5, -1.75, 0.5], size: [3, 1.25, 0.25], color: '#f4efe6' },
      { at: [-1, -0.75, 0.75], size: [4, 3, 0.25], color: '#6a8ae0' },
    ],
  },
  // A torch held out sideways: the grip, a collar, the head, its lit glass, and a faint beam.
  flashlight: {
    boxes: [
      { at: [-0.75, -0.5, -0.5], size: [2.5, 1, 1], color: '#3d4260' },
      { at: [1, -0.75, -0.75], size: [0.25, 1.5, 1.5], color: '#8e94b5' },
      { at: [1.75, -0.75, -0.75], size: [1, 1.5, 1.5], color: '#51587c' },
      { at: [2.75, -0.5, -0.5], size: [0.25, 1, 1], color: '#fff0b0', glow: true },
    ],
    beam: { at: [3, 0, 0], length: 6, from: 0.5, to: 2.25, color: '#ffe7a3' },
  },
};

/** What a card's figure holds: what the boss's file says for that card, else what its role does. */
export function propOf(card: LevelCard, figures: CardFigures): CardProp | null {
  return figures.props[card.id] ?? (card.avatar === 'manager' ? 'clipboard' : card.avatar === 'patrol' ? 'flashlight' : null);
}

const SRGB = THREE.SRGBColorSpace;

type Tones = Record<'lit' | 'shade', string>;
const toned = new Map<string, Tones>();

/** A color's top and side tones, in the office's pixel art's way: the lighter one a touch warmer. */
function tones(hex: string): Tones {
  const known = toned.get(hex);
  if (known) return known;
  const hsl = { h: 0, s: 0, l: 0 };
  new THREE.Color(hex).getHSL(hsl, SRGB);
  const at = (dl: number, dh: number, ds = 0) =>
    '#' + new THREE.Color().setHSL((hsl.h + dh + 1) % 1, Math.min(1, Math.max(0, hsl.s + ds)), Math.min(1, Math.max(0, hsl.l + dl)), SRGB).getHexString(SRGB);
  const out = { lit: at(0.08, -0.008, 0.02), shade: at(-0.09, 0.01, 0.03) };
  toned.set(hex, out);
  return out;
}

type Kind = 'front' | 'back' | 'right' | 'left' | 'top' | 'bottom';
interface Face {
  kind: Kind;
  /** Its normal, y up as three.js has it. */
  n: Vec3;
  /** Its corner and the two ways across it, in the figure's pixels (y down). */
  o: Vec3;
  u: Vec3;
  v: Vec3;
  U: number;
  V: number;
}

function facesOf({ at, size }: FigureBox): Face[] {
  const [x0, y0, z0] = at;
  const [w, h, d] = size;
  const [x1, y1, z1] = [x0 + w, y0 + h, z0 + d];
  return [
    { kind: 'front', n: [0, 0, 1], o: [x0, y0, z1], u: [1, 0, 0], v: [0, 1, 0], U: w, V: h },
    { kind: 'back', n: [0, 0, -1], o: [x1, y0, z0], u: [-1, 0, 0], v: [0, 1, 0], U: w, V: h },
    { kind: 'right', n: [1, 0, 0], o: [x1, y0, z1], u: [0, 0, -1], v: [0, 1, 0], U: d, V: h },
    { kind: 'left', n: [-1, 0, 0], o: [x0, y0, z0], u: [0, 0, 1], v: [0, 1, 0], U: d, V: h },
    { kind: 'top', n: [0, 1, 0], o: [x0, y0, z0], u: [1, 0, 0], v: [0, 0, 1], U: w, V: d },
    { kind: 'bottom', n: [0, -1, 0], o: [x0, y1, z1], u: [1, 0, 0], v: [0, 0, -1], U: w, V: d },
  ];
}

/** Flat-colored squares, gathered into one mesh. */
class Quads {
  readonly position: number[] = [];
  readonly color: number[] = [];
  readonly index: number[] = [];

  /** The square from `a` across `du` and `dv` (in three.js's axes), facing `n`. */
  add(a: Vec3, du: Vec3, dv: Vec3, n: Vec3, color: THREE.Color) {
    const i = this.position.length / 3;
    for (const [s, t] of [[0, 0], [1, 0], [1, 1], [0, 1]])
      this.position.push(a[0] + du[0] * s + dv[0] * t, a[1] + du[1] * s + dv[1] * t, a[2] + du[2] * s + dv[2] * t);
    for (let k = 0; k < 4; k++) this.color.push(color.r, color.g, color.b);
    // Wound to face `n`.
    const cross = [du[1] * dv[2] - du[2] * dv[1], du[2] * dv[0] - du[0] * dv[2], du[0] * dv[1] - du[1] * dv[0]];
    if (cross[0] * n[0] + cross[1] * n[1] + cross[2] * n[2] >= 0) this.index.push(i, i + 1, i + 2, i, i + 2, i + 3);
    else this.index.push(i, i + 2, i + 1, i, i + 3, i + 2);
  }

  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3));
    g.setIndex(this.index);
    return g;
  }
}

/** `figure` with `prop` in its hand. */
export function blockFigure(figure: CardFigure, prop: CardProp | null): Avatar {
  const held = prop ? PROPS[prop] : null;
  const [hx, hy, hz] = figure.hand;
  const solids: Solid[] = [
    ...figure.boxes.map((b, i) => ({ ...b, marks: figure.marks.filter((m) => m.box === i) })),
    ...(held?.boxes ?? []).map((b) => ({ ...b, at: [b.at[0] + hx, b.at[1] + hy, b.at[2] + hz] as Vec3 })),
  ];
  const body = solids[0];

  // How far the figure reaches seen from the front, in its pixels.
  const lo = [Infinity, Infinity];
  const hi = [-Infinity, -Infinity];
  for (const s of solids) {
    lo[0] = Math.min(lo[0], s.at[0]);
    lo[1] = Math.min(lo[1], s.at[1]);
    hi[0] = Math.max(hi[0], s.at[0] + s.size[0]);
    hi[1] = Math.max(hi[1], s.at[1] + s.size[1]);
  }

  /** The color of painted pixel (u, v) on `face` of `s`. */
  const colorAt = (s: Solid, face: Face, u: number, v: number): string => {
    if (s.glow) return s.color;
    if (face.kind !== 'front') return face.kind === 'top' ? tones(s.color).lit : tones(s.color).shade;
    for (const m of s.marks ?? []) {
      const [mu, mv] = [u - m.at[0] * FINE, v - m.at[1] * FINE];
      if (mu >= 0 && mv >= 0 && mu < m.size[0] * FINE && mv < m.size[1] * FINE) return m.color;
    }
    return s.color;
  };

  // The middle of the first box, which it turns about.
  const pivot: Vec3 = [body.at[0] + body.size[0] / 2, body.at[1] + body.size[1] / 2, body.at[2] + body.size[2] / 2];
  const toThree = (p: Vec3): Vec3 => [p[0] - pivot[0], -(p[1] - pivot[1]), p[2] - pivot[2]];
  const dir = (p: Vec3): Vec3 => [p[0], -p[1], p[2]];

  const quads = new Quads();
  const color = new THREE.Color();
  for (const s of solids)
    for (const face of facesOf(s)) {
      const [U, V] = [Math.round(face.U * FINE), Math.round(face.V * FINE)];
      const step = 1 / FINE;
      for (let v = 0; v < V; v++) {
        let u0 = 0;
        let run = colorAt(s, face, 0, v);
        for (let u = 1; u <= U; u++) {
          const here = u < U ? colorAt(s, face, u, v) : '';
          if (here === run) continue;
          const a: Vec3 = [
            face.o[0] + face.u[0] * u0 * step + face.v[0] * v * step,
            face.o[1] + face.u[1] * u0 * step + face.v[1] * v * step,
            face.o[2] + face.u[2] * u0 * step + face.v[2] * v * step,
          ];
          const du = dir(face.u.map((x) => x * (u - u0) * step) as Vec3);
          const dv = dir(face.v.map((x) => x * step) as Vec3);
          quads.add(toThree(a), du, dv, face.n, color.set(run));
          u0 = u;
          run = here;
        }
      }
    }

  const solid = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  const geometries = [quads.geometry()];
  const turning = new THREE.Group();
  turning.add(new THREE.Mesh(geometries[0], solid));

  let beamMaterial: THREE.MeshBasicMaterial | null = null;
  if (held?.beam) {
    const { at, length, from, to, color: beamColor } = held.beam;
    const start = toThree([hx + at[0], hy + at[1], hz + at[2]]);
    const g = new THREE.BufferGeometry();
    const p: number[] = [];
    const c: number[] = [];
    const lit = new THREE.Color(beamColor);
    for (const [x, r, a] of [[0, from, 0.32], [length, to, 0]])
      for (const [dy, dz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        p.push(start[0] + x, start[1] + dy * r, start[2] + dz * r);
        c.push(lit.r, lit.g, lit.b, a);
      }
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(c, 4));
    g.setIndex([0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7]);
    beamMaterial = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    turning.add(new THREE.Mesh(g, beamMaterial));
    geometries.push(g);
  }

  // Room left round it in the window for it to turn and for the card to turn about it; its middle in the window's.
  const scale = Math.min((0.74 * WINDOW_W) / (hi[0] - lo[0] + 2 * EDGE), (0.6 * WINDOW_W) / (hi[1] - lo[1] + 2 * EDGE));
  const object = new THREE.Group();
  object.add(turning);
  turning.position.set(pivot[0] - (lo[0] + hi[0]) / 2, -(pivot[1] - (lo[1] + hi[1]) / 2), 0);
  object.scale.setScalar(scale);

  return {
    object,
    reach: 0.75,
    crisp: true,
    pose(p) {
      turning.rotation.set(p.nod * 0.8, p.turn, 0);
    },
    dispose() {
      geometries.forEach((g) => g.dispose());
      solid.dispose();
      beamMaterial?.dispose();
    },
  };
}
