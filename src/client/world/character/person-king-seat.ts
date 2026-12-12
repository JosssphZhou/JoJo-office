import * as THREE from 'three';
import { HIPS } from './rig';

/** The hip pivot in skirt-local coordinates: the skirt hangs from the waist (y 0 at 0.56). */
const HIP = HIPS - .56;
/** The highest a cloth vertex lying over the lap may come down to: the thigh's radius above the hips, and a little. */
const LAP = HIP + .115;
/** Lowest a reclining robe may hang, just above the lounger's cushion (0.18 under the hips, see king-recline.ts). */
const CUSHION = HIP - .17;
/** The robe's shell radius at height `y`, as measured on the model: flaring from the waist to the hem. */
const shell = (y: number) => .275 - .17 * y;

/** Fold the existing robe and its trim together at the hips, preserving the standing mesh. */
export class KingSeatedRobe {
  private cloth: { geo: THREE.BufferGeometry; rest: Float32Array }[] = [];
  private amount = '';
  private folded = new THREE.Vector3();

  constructor(skirt: THREE.Group) {
    skirt.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return;
      // Both the exported model and the procedural fallback use skirt-local coordinates.
      o.updateMatrix();
      o.geometry.applyMatrix4(o.matrix);
      o.position.set(0, 0, 0); o.rotation.set(0, 0, 0); o.scale.setScalar(1);
      this.cloth.push({ geo: o.geometry, rest: Float32Array.from(o.geometry.attributes.position.array) });
    });
  }

  /** `lean` is a lounger back's angle: the skirt is then held level (see king-recline.ts) while the torso lies back. */
  update(sit: number, thigh = .25, lean = 0) {
    const key = `${sit.toFixed(3)}:${thigh.toFixed(3)}:${lean.toFixed(3)}`;
    if (key === this.amount) return;
    this.amount = key;
    for (const { geo, rest } of this.cloth) {
      const pos = geo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const x = rest[i * 3], y = rest[i * 3 + 1], z = rest[i * 3 + 2];
        if (lean) {
          const f = recline(x, y, z, lean, this.folded);
          pos.setXYZ(i, THREE.MathUtils.lerp(x, f.x, sit), THREE.MathUtils.lerp(y, f.y, sit), THREE.MathUtils.lerp(z, f.z, sit));
          continue;
        }
        const down = THREE.MathUtils.clamp(-y / .4, 0, 1);
        const front = THREE.MathUtils.clamp((z + .08) / .38, 0, 1);
        const foldedY = -.12 * down - .075 * down * down * front;
        const foldedZ = z * (1 - .65 * down) + (thigh - .05) * down * front;
        pos.setXYZ(i, x * (1 - .08 * down * sit), THREE.MathUtils.lerp(y, foldedY, sit), THREE.MathUtils.lerp(z, foldedZ, sit));
      }
      pos.needsUpdate = true;
      geo.computeVertexNormals(); geo.computeBoundingBox(); geo.computeBoundingSphere();
    }
  }
}

/** Turns (y, z) back by `a` about the hip pivot, the way the torso lies back. */
function lieBack(y: number, z: number, a: number): [number, number] {
  const dy = y - HIP, c = Math.cos(a), s = Math.sin(a);
  return [HIP + dy * c + z * s, z * c - dy * s];
}

/**
 * A robe vertex, reclining: above the hips it lies back with the torso, so the shirt underneath stays
 * covered; below them the front lies forward over the thighs and the sides hang beside the hips. Each
 * vertex is split into its point on the robe's shell and how far it stands off it (the ermine, the gold
 * placket, the pleats), and that thickness is put back along the folded cloth, so the trim keeps its depth.
 */
function recline(x: number, y: number, z: number, lean: number, out: THREE.Vector3): THREE.Vector3 {
  if (y >= HIP) {
    const [ly, lz] = lieBack(y, z, lean);
    return out.set(x, ly, lz);
  }
  const r = Math.hypot(x, z);
  const ux = r ? x / r : 0, uz = r ? z / r : 1;
  const off = r - shell(y);
  // Where this column of cloth crosses the hips, lain back with the torso.
  const [y0, z0] = lieBack(HIP, uz * shell(HIP), lean);
  const hang = HIP - y;
  const front = THREE.MathUtils.smoothstep(uz, .2, .75);
  // Over the lap: down the belly into the crease, then forward along the thighs.
  const crease = (1 - Math.min(hang / .1, 1)) ** 2;
  // Between the thighs it sags, deepest toward the hem, so it hides what is under the hips seen from the feet.
  const sag = (1 - THREE.MathUtils.smoothstep(Math.abs(x), .03, .1)) * THREE.MathUtils.smoothstep(hang, .05, .25) * .16;
  const lapY = LAP + (y0 - LAP) * crease - sag, lapZ = z0 + hang * 1.6;
  // At the sides: straight down, gathered a little so the hem stays off the cushion.
  const sideY = y0 - hang * .6;
  // The cloth's outward direction: out where it hangs, out from the belly at the crease, up on the lap.
  const nx = ux * THREE.MathUtils.lerp(1, crease, front);
  const ny = front * THREE.MathUtils.lerp(1, uz * Math.sin(lean), crease);
  const nz = uz * THREE.MathUtils.lerp(1, crease * Math.cos(lean), front);
  const n = Math.hypot(nx, ny, nz) || 1;
  return out.set(
    ux * shell(y) + off * nx / n,
    Math.max(CUSHION, THREE.MathUtils.lerp(sideY, lapY, front) + off * ny / n),
    THREE.MathUtils.lerp(z0, lapZ, front) + off * nz / n,
  );
}
