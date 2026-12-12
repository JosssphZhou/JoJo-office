import * as THREE from 'three';
import { mesh, toonUnique } from '../toon';
import type { PersonRig } from './rig';

// The king's legs, in place of the plain trousers: wine velvet breeches that carry the robe's colour on
// under its ermine hem, a gold garter below the knee, white stockings and short brown boots with a gold
// cuff. Two rigid pieces on each leg, the thigh and everything from the knee down, so standing, walking
// and sitting show the same legs; sitting only bends the knee. A suit cut from the robes dresses them in
// its own colours (see LegStyle): a doctor's black, or bare legs in slippers under a bathrobe.

/** What's on the legs: breeches, stockings, boots and their soles, and the gold of the garter and the boot's cuff (null: none). */
export interface LegStyle {
  breeches: string;
  stocking: string;
  leather: string;
  sole: string;
  trim: string | null;
  /** Bare legs, in their own skin, instead of breeches and stockings. */
  bare?: boolean;
  /** Soft slippers instead of boots. */
  slippers?: boolean;
}

export const KING_LEGS: LegStyle = { breeches: '#772945', stocking: '#fff6ea', leather: '#6b3b26', sole: '#3a2219', trim: '#ecb741' };

/** The knee below the hip pivot standing, and the sole below the knee (the feet stay at 0.05, like everyone's). */
const KNEE = .06;
const SHIN = .31;
const SOLE = -SHIN;

/** Gold like the modelled regalia's (see kingModelParts), without an outline that would swallow a thin band. */
function gold(color: string): THREE.Material {
  const m = new THREE.MeshPhongMaterial({ color, specular: '#fff0bd', shininess: 65 });
  m.userData.outlineParameters = { visible: false };
  return m;
}

/** A smooth turned shape from (radius, height) pairs, top to bottom. */
const turned = (points: number[][], mat: THREE.Material) =>
  mesh(new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)).reverse(), 20), mat);

export class KingLegs {
  /** The materials made here (bare legs wear the person's own skin, which isn't). */
  private own: THREE.Material[] = [];
  private breeches: THREE.Material;
  private stocking: THREE.Material;
  private leather: THREE.Material;
  private sole: THREE.Material;
  private gold: THREE.Material | null;
  private legs: { leg: THREE.Object3D; thigh: THREE.Group; knee: THREE.Group }[] = [];
  private hidden: THREE.Object3D[] = [];

  constructor(private rig: PersonRig, private style: LegStyle = KING_LEGS, skin?: THREE.Material) {
    const made = <T extends THREE.Material>(m: T): T => (this.own.push(m), m);
    const bare = style.bare && skin;
    this.breeches = bare ? skin : made(toonUnique(style.breeches));
    this.stocking = bare ? skin : made(toonUnique(style.stocking));
    this.leather = made(toonUnique(style.leather));
    this.sole = made(toonUnique(style.sole));
    this.gold = style.trim ? made(gold(style.trim)) : null;
    for (const leg of [rig.legL, rig.legR]) {
      // The plain trousers stay on the rig, out of sight, for when the robes come off.
      for (const child of leg.children) if (child instanceof THREE.Mesh && child.visible) { child.visible = false; this.hidden.push(child); }
      const thigh = new THREE.Group(), knee = new THREE.Group();
      thigh.add(mesh(new THREE.CylinderGeometry(.09, .09, 1, 20).translate(0, -.5, 0), this.breeches));
      thigh.add(mesh(new THREE.SphereGeometry(.09, 20, 12), this.breeches));
      knee.add(...this.shin());
      knee.position.y = -KNEE;
      leg.add(thigh, knee);
      this.legs.push({ leg, thigh, knee });
    }
  }

  /** Knee-local, the knee at 0 and the toe toward +z: knee cap, garter, stocking and boot (or the ankle, into a slipper). */
  private shin(): THREE.Object3D[] {
    const { breeches, stocking, leather } = this;
    const parts: THREE.Object3D[] = [
      mesh(new THREE.SphereGeometry(.092, 20, 12), breeches),
      turned([[.092, 0], [.09, -.035], [.084, -.062]], breeches),
    ];
    if (this.gold) parts.push(mesh(new THREE.TorusGeometry(.083, .013, 8, 24).rotateX(Math.PI / 2), this.gold, 0, -.064, 0));
    const top = SOLE + .15;
    if (this.style.slippers) {
      // Down past the ankle into a soft slipper: a puffed cap over the foot on a thick sole.
      parts.push(turned([[.08, -.06], [.081, -.09], [.074, -.13], [.066, -.18], [.058, -.23], [.056, SOLE + .05]], stocking));
      const slipper = mesh(new THREE.SphereGeometry(1, 20, 12), leather, 0, SOLE + .05, .045);
      slipper.scale.set(.09, .062, .132);
      parts.push(slipper);
    } else {
      parts.push(turned([[.08, -.06], [.081, -.09], [.074, -.13], [.068, -.165]], stocking));
      parts.push(turned([[.078, top], [.076, top - .05], [.072, SOLE + .03]], leather));
      if (this.gold) parts.push(turned([[.084, top + .018], [.088, top], [.084, top - .02]], this.gold));
      const foot = mesh(new THREE.SphereGeometry(1, 20, 12), leather, 0, SOLE + .056, .04);
      foot.scale.set(.074, .056, .118);
      parts.push(foot);
    }
    // The sole: a rounded slab under the foot, a little longer than it at the toe.
    const shape = new THREE.Shape().absellipse(0, 0, .078, .13, 0, Math.PI * 2);
    const slab = new THREE.ExtrudeGeometry(shape, { depth: .018, bevelEnabled: true, bevelThickness: .005, bevelSize: .005, bevelSegments: 2, curveSegments: 20 });
    slab.rotateX(Math.PI / 2).translate(0, SOLE + .023, .035);
    parts.push(mesh(slab, this.sole));
    return parts;
  }

  /** `thigh` long from hip to knee as they sit (`sit` 0 to 1); `straight` keeps the knee unbent, legs out along a lounger. */
  update(sit: number, thigh: number, straight = false) {
    const reach = straight ? Math.max(thigh - SHIN, KNEE) : thigh;
    for (const { leg, thigh: upper, knee } of this.legs) {
      const length = THREE.MathUtils.lerp(KNEE, reach, sit);
      upper.scale.y = length;
      knee.position.y = -length;
      // Seated, undo the hip's turn below the knee so the shin hangs straight down whatever the hip did.
      knee.rotation.x = straight ? 0 : -leg.rotation.x * sit;
    }
  }

  dispose() {
    for (const { thigh, knee } of this.legs) for (const g of [thigh, knee]) {
      g.removeFromParent();
      g.traverse(o => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
    }
    for (const m of this.own) m.dispose();
    for (const o of this.hidden) o.visible = true;
    this.legs = []; this.hidden = []; this.own = [];
  }
}
