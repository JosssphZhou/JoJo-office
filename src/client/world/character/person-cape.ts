import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mesh, toonUnique } from '../toon';
import type { KingStyle } from './king-style';
import type { SeatSurface } from './seat-surface';

// A cape hung from the top of someone's back: the king's (see person-king.ts), or one from the wardrobe
// over anything else they have on. It's posed each frame: it trails as they walk, lifts as they jump, and
// folds up behind them when they sit.

/** How a cape is cut and coloured (see KingStyle). */
export type CapeCut = Pick<KingStyle, 'capeLen' | 'capeTop' | 'capeHem' | 'wrapTop' | 'wrapHem' | 'pleats' | 'bend' | 'sitTuck' | 'capeColor' | 'capeLining' | 'hemFur' | 'fur' | 'spots' | 'spotSize'>;

/** A cape's colours: its velvet outside, and its lining. */
export interface CapeColors {
  outer: string;
  lining: string;
}

/** The cape hangs from here (body-local): the top of the back, just under the collar. */
export const CAPE_Y = 1.0;
export const CAPE_Z = -0.05;

/** A material for small bits (gems, pearls, spots, a lining), drawn without the cartoon outline, which would swallow them. */
export function trim(color: string): THREE.MeshToonMaterial {
  const m = toonUnique(color);
  m.userData.outlineParameters = { visible: false };
  return m;
}

/** The cape's cloth: rows from the shoulders down, each a curve round the back with folds deepening toward the hem. */
function capeGeometry(s: CapeCut): { geo: THREE.BufferGeometry; hem: THREE.Vector3[] } {
  const rows = 12;
  const cols = 28;
  const pos: number[] = [];
  const hem: THREE.Vector3[] = [];
  for (let i = 0; i <= rows; i++) {
    const k = i / rows;
    const y = -s.capeLen * k;
    // Out from the back quickly, then straight down: a bell, not a cone.
    const flare = 1 - (1 - k) * (1 - k);
    const r = THREE.MathUtils.lerp(s.capeTop, s.capeHem, flare);
    const half = THREE.MathUtils.lerp(s.wrapTop, s.wrapHem, flare);
    for (let j = 0; j <= cols; j++) {
      const u = (j / cols) * 2 - 1;
      const a = Math.PI + u * half;
      const fold = Math.cos(u * s.pleats * Math.PI) * 0.022 * k;
      const rr = r + fold;
      pos.push(Math.sin(a) * rr, y, Math.cos(a) * rr);
      if (i === rows) hem.push(new THREE.Vector3(Math.sin(a) * rr, y, Math.cos(a) * rr));
    }
  }
  const index: number[] = [];
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      const a = i * (cols + 1) + j;
      const b = a + cols + 1;
      index.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return { geo, hem };
}

export class Cape {
  /** Its hinge at the top of the back, for the body: tipped back as they walk, shortened as they sit. */
  readonly group: THREE.Group;
  /** Its meshes, as they were made, to bend from (see bendTo), and how far they're bent now. */
  private cloth: { geo: THREE.BufferGeometry; rest: Float32Array }[] = [];
  private bent = 0;
  private sway = 0;
  /** Its velvet outside and its lining in, to colour it another way (see paint). */
  private outer: THREE.MeshToonMaterial[] = [];
  private lining: THREE.MeshToonMaterial[] = [];
  /** Their colours as made, for painting it back. */
  private base?: { outer: THREE.Color[]; lining: THREE.Color[] };

  /** Made here, cut as `cut` has it; or the modelled one (`model`, see kingModelParts), whose own materials it paints. */
  constructor(private cut: CapeCut, model?: THREE.Group) {
    if (model) {
      this.group = model;
      model.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        this.cloth.push({ geo: o.geometry, rest: Float32Array.from(o.geometry.attributes.position.array) });
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
          if (m.name === 'Velvet') this.outer.push(m);
          if (m.name.startsWith('Lining')) this.lining.push(m);
        }
      });
      this.bent = Infinity;
    } else this.group = this.build();
    this.group.position.set(0, CAPE_Y, CAPE_Z);
  }

  /** The cape, velvet outside and its lining in, with ermine along its hem. */
  private build(): THREE.Group {
    const s = this.cut;
    const g = new THREE.Group();
    const { geo, hem } = capeGeometry(s);
    const velvet = toonUnique(s.capeColor);
    velvet.side = THREE.FrontSide;
    const lining = trim(s.capeLining);
    lining.side = THREE.BackSide;
    this.outer.push(velvet);
    this.lining.push(lining);
    g.add(mesh(geo, velvet, 0, 0, 0), mesh(geo, lining, 0, 0, 0, false));
    if (s.hemFur) {
      const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(hem), 40, 0.035, 6);
      g.add(mesh(tube, toonUnique(s.fur), 0, 0, 0));
      const tail = new THREE.CapsuleGeometry(0.01 * s.spotSize, 0.028 * s.spotSize, 3, 6);
      const tails: THREE.BufferGeometry[] = [];
      for (let i = 1; i < hem.length - 1; i += 3) tails.push(tail.clone().translate(hem[i].x * 1.08, hem[i].y + (i % 2 ? 0.01 : -0.012), hem[i].z * 1.08));
      const dots = mergeGeometries(tails);
      g.add(mesh(dots, trim(s.spots), 0, 0, 0, false));
      this.cloth.push({ geo: tube, rest: Float32Array.from(tube.attributes.position.array) }, { geo: dots, rest: Float32Array.from(dots.attributes.position.array) });
    }
    this.cloth.unshift({ geo, rest: Float32Array.from(geo.attributes.position.array) });
    return g;
  }

  /** Colours it another way (velvet `outer`, lined `lining`), or back as it was made (null). */
  paint(colors: CapeColors | null) {
    this.base ??= { outer: this.outer.map((m) => m.color.clone()), lining: this.lining.map((m) => m.color.clone()) };
    this.outer.forEach((m, i) => m.color.set(colors?.outer ?? this.base!.outer[i]));
    this.lining.forEach((m, i) => m.color.set(colors?.lining ?? this.base!.lining[i]));
  }

  /**
   * Tipped back as hard as they `walk` (and waving with their steps), lifted while they're in the air,
   * folded up behind them as they sit (`sit` 0 standing … 1 sitting) on the seat `fit` measured, if any.
   */
  pose(dt: number, t: number, walk: number, airborne: boolean, sit: number, step: number, fit: SeatSurface | null) {
    const want = airborne ? 0.35 : 0.06 + walk * 0.2 + Math.sin(step * 2) * 0.035 * walk + Math.sin(t * 1.4) * 0.012;
    this.sway += (want - this.sway) * Math.min(1, dt * 8);
    // Sitting, it's tucked between their back and the chair's, folded up off the seat.
    const lean = THREE.MathUtils.lerp(this.sway, 0.02, sit);
    this.group.rotation.x = lean * (1 - this.cut.bend);
    this.bendTo(lean * this.cut.bend);
    this.group.scale.set(1 - sit * this.cut.sitTuck * 0.35, 1 - sit * (fit?.recline ? .65 : fit ? .3 : .42), 1 - sit * 0.9);
    this.group.position.z = CAPE_Z - sit * (fit?.recline ? .235 : .10);
  }

  /** Bends the cloth back `a` at its hem, less and less up toward the shoulders, so it curves off the back. */
  private bendTo(a: number) {
    if (Math.abs(a - this.bent) < 0.003) return;
    this.bent = a;
    const len = this.cut.capeLen;
    for (const { geo, rest } of this.cloth) {
      const pos = geo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const y = rest[i * 3 + 1];
        const z = rest[i * 3 + 2];
        const th = a * 1.3 * Math.pow(THREE.MathUtils.clamp(-y / len, 0, 1.1), 1.5);
        const c = Math.cos(th);
        const sn = Math.sin(th);
        pos.setXYZ(i, rest[i * 3], y * c - z * sn, y * sn + z * c);
      }
      pos.needsUpdate = true;
      geo.computeVertexNormals();
      geo.computeBoundingBox();
      geo.computeBoundingSphere();
    }
  }

  /** Takes it off, and frees what it was made of. */
  dispose() {
    this.group.removeFromParent();
    const materials = new Set<THREE.Material>();
    this.group.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.geometry.dispose();
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) materials.add(m);
    });
    for (const m of materials) m.dispose();
  }
}
