import * as THREE from 'three';
import { wearsKing, type Look } from '../../../shared/avatar';
import { features } from '../../core/features';
import { mesh, toonUnique } from '../toon';
import type { Person } from './person';
import { worn, type PersonRig } from './rig';
import { kingModelParts, loadKingModel } from './person-king-model';
import { attachKingFace, type KingFace } from './person-king-face';
import { KingSeatedRobe } from './person-king-seat';
import { KingLegs } from './king-legs';
import { KING, ROBE_COLORS, type KingStyle } from './king-style';
import { Cape, trim, type CapeColors } from './person-cape';
import { measureSeat, type SeatSurface } from './seat-surface';
import { HIPS } from './rig';
import { reclineKing } from './king-recline';

export { KING, type KingStyle } from './king-style';

// The king's robes, for the one person the office crowns (see wearsKing in shared/avatar.ts): a gold
// crown, a velvet cape with an ermine collar and hem, and a tunic with a gold belt over their own shirt.
// Hung off the parts they move with, like a holiday outfit (person-outfit.ts), and the cape is posed each
// frame (see person-cape.ts). The same robes in the wardrobe's other colours go on the king alone; cut
// down to the robes alone, without the crown, the cape and the king's face, they're a doctor's gown or a
// bathrobe on anyone (see king-style.ts).

/** How much higher the name tag and anything else over the head go on the king, to clear the crown's points. */
export const CROWN_LIFT = 0.16;

/**
 * How what's worn on the head and on the face fits the king's own modelled head (see person-king-model.ts),
 * scaled and raised from their own head's frame: its hair is 1.4 times as wide, its eyes 0.09 higher and
 * 0.025 further apart, and the top of its hair (0.49) 0.11 higher than the top of theirs (0.375). What's on
 * the head is stretched up just enough that both its brow (at their eyes) and its crown land where his are.
 */
export const PORTRAIT_HEAD = {
  head: { scale: new THREE.Vector3(1.45, 1.07, 1.2), y: 0.089 },
  face: { scale: new THREE.Vector3(1.2, 1.05, 1.05), y: 0.09 },
} as const;

/** Where things are on a person (see Person's constructor): the torso's middle, and the hand down an arm. */
const TORSO_Y = 0.72;
const HAND = -0.38;

/** Black ermine tails dotted over a fur ring `r` round (in its own plane, x and z). */
function ermineSpots(g: THREE.Object3D, r: number, tube: number, y: number, n: number, mat: THREE.Material, size = 1, from = 0, to = Math.PI * 2) {
  const geo = new THREE.CapsuleGeometry(0.011 * size, 0.03 * size, 3, 6);
  for (let i = 0; i < n; i++) {
    const a = from + ((i + 0.5) / n) * (to - from);
    const up = i % 2 ? 0.6 : -0.2;
    const spot = mesh(geo, mat, Math.sin(a) * (r + tube * 0.92), y + up * tube * 0.6, Math.cos(a) * (r + tube * 0.92), false);
    spot.rotation.y = a;
    g.add(spot);
  }
}

/** The crown, head-local (the head's middle is 0,0,0, 0.34 round; the face looks down +z). */
export function kingCrown(s: KingStyle): THREE.Group {
  const g = new THREE.Group();
  const gold = toonUnique(s.gold);
  const dark = trim(s.goldDark);
  const R = s.crownR;
  const top = s.crownY + s.bandH;
  // The band, a little wider at the top, with a raised rim round its foot and its top.
  const band = new THREE.CylinderGeometry(R * 1.04, R, s.bandH, 32, 1, true);
  const bandMesh = mesh(band, gold, 0, s.crownY + s.bandH / 2, 0);
  (bandMesh.material as THREE.Material).side = THREE.DoubleSide;
  g.add(bandMesh);
  for (const [y, r] of [
    [s.crownY, R + 0.004],
    [top, R * 1.04 + 0.004],
  ]) {
    const rim = mesh(new THREE.TorusGeometry(r, 0.016, 6, 40), gold, 0, y, 0);
    rim.rotation.x = Math.PI / 2;
    g.add(rim);
  }
  // Gems round the band: the big one at the front, then the others in turn.
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const big = i === 0;
    const gem = mesh(new THREE.SphereGeometry(big ? 0.042 : 0.03, 12, 8), trim(s.gems[i % s.gems.length]), 0, 0, 0, false);
    gem.position.set(Math.sin(a) * (R * 1.02 + 0.006), s.crownY + s.bandH / 2, Math.cos(a) * (R * 1.02 + 0.006));
    gem.scale.set(1, big ? 1.25 : 1, 0.55);
    gem.rotation.y = a;
    g.add(gem);
    const setting = mesh(new THREE.TorusGeometry(big ? 0.044 : 0.032, 0.008, 5, 16), dark, 0, 0, 0, false);
    setting.position.copy(gem.position);
    setting.rotation.y = a;
    g.add(setting);
  }
  const pearl = trim('#fffaf0');
  if (s.crown === 'points' || s.crown === 'fleur') {
    // Points round the top, each a flat-sided wedge rising off the band, with a pearl on its tip.
    for (let i = 0; i < s.points * 2; i++) {
      const a = (i / (s.points * 2)) * Math.PI * 2;
      const tall = i % 2 === 0;
      if (s.crown === 'points' && !tall) continue;
      const h = tall ? s.pointH : s.pointH * 0.55;
      const w = ((Math.PI * 2 * R) / (s.points * 2)) * (tall ? 1.15 : 0.8);
      const shape = new THREE.Shape();
      shape.moveTo(-w / 2, 0);
      shape.lineTo(w / 2, 0);
      if (s.crown === 'fleur' && tall) {
        // A fleur-de-lis: a tall middle petal and two curling out at its sides.
        shape.quadraticCurveTo(w * 0.55, h * 0.55, w * 0.22, h * 0.5);
        shape.quadraticCurveTo(w * 0.18, h * 0.85, 0, h);
        shape.quadraticCurveTo(-w * 0.18, h * 0.85, -w * 0.22, h * 0.5);
        shape.quadraticCurveTo(-w * 0.55, h * 0.55, -w / 2, 0);
      } else {
        shape.quadraticCurveTo(w * 0.12, h * 0.4, 0, h);
        shape.quadraticCurveTo(-w * 0.12, h * 0.4, -w / 2, 0);
      }
      const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.022, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 1, curveSegments: 6 });
      geo.translate(0, 0, -0.011);
      const point = mesh(geo, gold, Math.sin(a) * R * 1.04, top - 0.01, Math.cos(a) * R * 1.04);
      point.rotation.y = a;
      point.rotation.x = -0.12;
      g.add(point);
      const tip = mesh(new THREE.SphereGeometry(tall ? 0.03 : 0.022, 10, 8), pearl, 0, 0, 0, false);
      tip.position.set(Math.sin(a) * (R * 1.04 + 0.02), top + h + 0.01, Math.cos(a) * (R * 1.04 + 0.02));
      g.add(tip);
    }
  }
  if (s.cap || s.crown === 'imperial') {
    // A velvet cap filling the crown, puffed up over the head.
    const cap = mesh(new THREE.SphereGeometry(R * 0.98, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), toonUnique(s.velvet), 0, top - 0.02, 0);
    cap.scale.y = s.crown === 'imperial' ? 0.7 : 0.45;
    g.add(cap);
  }
  if (s.crown === 'imperial') {
    // Two gold arches crossing over the cap, and an orb with a cross on top.
    for (const ry of [0, Math.PI / 2]) {
      const arch = mesh(new THREE.TorusGeometry(R * 1.0, 0.022, 8, 32, Math.PI), gold, 0, top - 0.02, 0);
      arch.scale.y = 0.78;
      arch.rotation.y = ry;
      g.add(arch);
    }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      g.add(mesh(new THREE.SphereGeometry(0.02, 8, 6), pearl, Math.sin(a) * R * 1.05, top + 0.015, Math.cos(a) * R * 1.05, false));
    }
    const peak = top - 0.02 + R * 0.78;
    g.add(mesh(new THREE.SphereGeometry(0.05, 14, 10), gold, 0, peak + 0.04, 0));
    g.add(mesh(new THREE.BoxGeometry(0.022, 0.1, 0.022), gold, 0, peak + 0.13, 0));
    g.add(mesh(new THREE.BoxGeometry(0.07, 0.022, 0.022), gold, 0, peak + 0.15, 0));
  }
  g.rotation.x = s.tilt;
  g.traverse((o) => ((o as THREE.Mesh).castShadow = true));
  return g;
}

/** What the king wears, hung on a person's rig, and its pose each frame (see update). */
export class KingOutfit {
  private parts: THREE.Object3D[] = [];
  /** The crown, while it has one (see hideCrown). */
  private crown: THREE.Object3D | null = null;
  private crownHidden = false;
  /** The cape: the king's own, or one from the wardrobe (see setCape). A suit cut from the robes has none of its own. */
  private cape: Cape | null = null;
  private capeColors: CapeColors | null = null;
  private capeHidden = false;
  /** In the right hand (armL) while it has nothing else to hold. */
  scepter: THREE.Group | null = null;
  private scepterGrip: THREE.Object3D[] = [];
  /** The robe's skirt, hung from the waist: it swings as they walk and rides up as they sit. */
  private skirt: THREE.Group | null = null;
  private seatedRobe?: KingSeatedRobe;
  private legs: KingLegs;
  private seatFit: SeatSurface | null = null;
  private seatKey = '';
  private seatRetry = 0;
  private collar?: THREE.Group;

  private disposed = false;
  private baseHead: THREE.Object3D[] = [];
  private replacedHead = false;
  face: KingFace | null = null;
  /** False means the procedural outfit remains visible (including failed requests). */
  readonly ready: Promise<boolean>;

  constructor(
    private rig: PersonRig,
    readonly style: KingStyle = KING,
    skin?: THREE.Material,
    hair?: THREE.Material,
    load: (() => Promise<THREE.Group>) | null = typeof window === 'undefined' || !style.model ? null : loadKingModel,
  ) {
    // Their own head, which the king's modelled one takes the place of: not what's worn on it (a hat).
    this.baseHead = rig.head.children.filter((o) => !o.userData.wear);
    this.legs = new KingLegs(rig, style.legs, skin);
    this.build();
    this.prepareSeat();
    this.ready = load ? load().then((source) => {
      if (this.disposed) return false;
      const s = this.style;
      const p = kingModelParts(source, skin, hair, s.paint, s.shiny);
      this.clearParts();
      const { head, torso, body, armL, armR } = this.rig;
      if (s.regalia) {
        // Detach, rather than hide: Person's talking animation toggles mouth visibility.
        for (const o of this.baseHead) o.removeFromParent();
        this.replacedHead = true;
        this.face = attachKingFace(p.face);
        this.crown = p.crown;
        this.put(head, p.crown);
        this.put(head, p.face);
      }
      this.put(torso, p.torso);
      this.put(body, p.collar);
      this.collar = p.collar;
      this.skirt = p.skirt;
      p.skirt.position.y = 0.56 - TORSO_Y;
      this.put(torso, p.skirt);
      this.put(armL, p.sleeve_right);
      this.put(armR, p.sleeve_left);
      this.scepter = s.scepter ? p.scepter : null;
      if (this.scepter) {
        p.scepter.traverse(o => {
          if (o instanceof THREE.Mesh && (o.material === skin || (!Array.isArray(o.material) && o.material.name === 'Skin__no_outline'))) this.scepterGrip.push(o);
        });
        p.scepter.position.set(0, HAND, 0.04);
        this.put(armL, p.scepter);
      }
      this.cape = new Cape(s, p.cape);
      this.put(body, this.cape.group);
      this.dressUp();
      this.prepareSeat();
      return true;
    }).catch(() => false) : Promise.resolve(false);
  }

  private prepareSeat() {
    this.seatedRobe = this.skirt ? new KingSeatedRobe(this.skirt) : undefined;
  }

  /** Hangs `o` off `on`. */
  private put(on: THREE.Object3D, o: THREE.Object3D) {
    on.add(worn(o));
    this.parts.push(o);
  }

  private build() {
    const s = this.style;
    const { head, body, torso, armL } = this.rig;
    if (s.regalia) this.put(head, (this.crown = kingCrown(s)));
    const gold = toonUnique(s.gold);
    const fur = toonUnique(s.fur);
    const spots = trim(s.spots);
    if (s.tunic) {
      // A tunic over the shirt, a little bigger than the torso it covers, its front edged in gold.
      this.put(torso, mesh(new THREE.CapsuleGeometry(0.272, 0.28, 6, 14), toonUnique(s.tunic)));
      this.put(torso, mesh(new THREE.BoxGeometry(0.05, 0.42, 0.03), gold, 0, 0.06, 0.268));
    }
    if (s.belt) {
      const belt = mesh(new THREE.CylinderGeometry(0.284, 0.284, 0.06, 28), gold, 0, 0.55 - TORSO_Y, 0);
      this.put(torso, belt);
      this.put(torso, mesh(new THREE.BoxGeometry(0.09, 0.08, 0.03), gold, 0, 0.55 - TORSO_Y, 0.29));
      this.put(torso, mesh(new THREE.SphereGeometry(0.022, 10, 8), trim(s.gems[0]), 0, 0.55 - TORSO_Y, 0.305, false));
    }
    if (s.chain) {
      const chain = mesh(new THREE.TorusGeometry(0.2, 0.014, 6, 32, Math.PI), gold, 0, 1.0 - TORSO_Y, 0.12);
      chain.rotation.set(-Math.PI / 2 + 0.75, 0, Math.PI);
      this.put(torso, chain);
      const medal = mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.02, 18), gold, 0, 0.86 - TORSO_Y, 0.255);
      medal.rotation.x = Math.PI / 2 - 0.25;
      this.put(torso, medal);
      this.put(torso, mesh(new THREE.SphereGeometry(0.025, 10, 8), trim(s.gems[1 % s.gems.length]), 0, 0.86 - TORSO_Y, 0.272, false));
    }
    if (s.robe) {
      // Down from the belt, flaring out to the shins, its hem trimmed in ermine.
      // Its outline is measured down from the waist (y 0.56), so it can be shortened from there.
      const WAIST = 0.56;
      const drop = WAIST - s.robeHem;
      const hemR = 0.29 + drop * 0.16;
      const skirt = (this.skirt = new THREE.Group());
      skirt.position.y = WAIST - TORSO_Y;
      const outline = new THREE.LatheGeometry(
        [
          [hemR, -drop],
          [0.3 + drop * 0.07, -drop * 0.7],
          [0.295, -drop * 0.35],
          [0.285, 0],
        ].map(([r, y]) => new THREE.Vector2(r, y)),
        32,
      );
      const velvet = toonUnique(s.robe);
      velvet.side = THREE.DoubleSide;
      skirt.add(mesh(outline, velvet));
      const hemRing = mesh(new THREE.TorusGeometry(hemR, 0.035, 8, 36), fur, 0, -drop, 0);
      hemRing.rotation.x = Math.PI / 2;
      skirt.add(hemRing);
      // Ermine down the front, where it opens.
      const front = mesh(new THREE.BoxGeometry(0.07, drop, 0.03), fur, 0, -drop / 2, 0.29 + drop * 0.08);
      front.rotation.x = -Math.atan2(hemR - 0.285, drop);
      skirt.add(front);
      this.put(torso, skirt);
    }
    // The ermine: a fat ring round the neck, or a short capelet over the shoulders, dotted with tails.
    const collar = new THREE.Group();
    this.collar = collar;
    if (s.ermine === 'capelet') {
      const lathe = new THREE.LatheGeometry(
        [
          [0.34, -0.13],
          [0.375, -0.1],
          [0.37, -0.04],
          [0.33, 0.04],
          [0.27, 0.1],
          [0.2, 0.12],
        ].map(([r, y]) => new THREE.Vector2(0.2 + (r - 0.2) * s.capelet, y * (0.6 + 0.4 * s.capelet))),
        32,
      );
      collar.add(mesh(lathe, fur, 0, 0, 0));
      ermineSpots(collar, 0.2 + 0.13 * s.capelet, 0.02, -0.04 * s.capelet, 14, spots, s.spotSize);
      ermineSpots(collar, 0.2 + 0.06 * s.capelet, 0.02, 0.07, 9, spots, s.spotSize);
    } else {
      const ring = mesh(new THREE.TorusGeometry(0.235, 0.07, 10, 32), fur, 0, 0, 0);
      ring.rotation.x = Math.PI / 2;
      ring.scale.z = 0.8;
      collar.add(ring);
      ermineSpots(collar, 0.235, 0.07, 0, 12, spots, s.spotSize);
    }
    collar.position.y = 1.03;
    this.put(body, collar);
    this.cape = new Cape(s);
    this.put(body, this.cape.group);
    if (s.scepter) {
      // A gold rod with a jewelled orb on top, held upright in the right fist (armL, see person.ts).
      const sc = (this.scepter = new THREE.Group());
      sc.add(mesh(new THREE.CylinderGeometry(0.03, 0.034, 0.6, 10), gold, 0, 0.12, 0));
      sc.add(mesh(new THREE.SphereGeometry(0.045, 12, 8), gold, 0, -0.18, 0));
      sc.add(mesh(new THREE.SphereGeometry(0.085, 16, 12), gold, 0, 0.48, 0));
      sc.add(mesh(new THREE.SphereGeometry(0.05, 12, 10), trim(s.gems[0]), 0, 0.48, 0.05, false));
      sc.add(mesh(new THREE.ConeGeometry(0.04, 0.1, 10), gold, 0, 0.6, 0));
      sc.position.set(0, HAND, 0.04);
      this.put(armL, sc);
    }
    for (const p of this.parts) p.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.castShadow = true;
      for (const mat of Array.isArray(o.material) ? o.material : [o.material]) mat.userData.kingOwned = true;
    });
    this.dressUp();
  }

  /** The crown off (`hidden`) for something else on the head (a hat, ears), or back on. */
  hideCrown(hidden: boolean) {
    this.crownHidden = hidden;
    this.dressUp();
  }

  /** Whether the king's own modelled head is on in place of theirs (see PORTRAIT_HEAD). */
  get portrait(): boolean {
    return this.replacedHead;
  }

  /** Whether a cape hangs down their back (their own, or one from the wardrobe), which what goes on the back goes over. */
  get caped(): boolean {
    return !!this.cape?.group.visible;
  }

  /** Whether the crown shows over their head, which the name tag clears (see CROWN_LIFT). */
  get crowned(): boolean {
    return !!this.crown && !this.crownHidden;
  }

  /**
   * A cape from the wardrobe, in `colors`, worn as the robes' cape (none, null: the king's own, and a suit
   * cut from the robes has none); his own put away (`hidden`) for something else that takes its place.
   */
  setCape(colors: CapeColors | null, hidden = false) {
    this.capeColors = colors;
    this.capeHidden = hidden;
    this.dressUp();
  }

  /** Shows the crown and the cape as asked (see hideCrown and setCape). */
  private dressUp() {
    if (this.crown) this.crown.visible = !this.crownHidden;
    if (!this.cape) return;
    this.cape.group.visible = !!this.capeColors || (this.style.regalia && !this.capeHidden);
    this.cape.paint(this.capeColors);
  }

  /**
   * Poses the cape and the robe: the cape trails as they walk and lifts as they jump (see Cape.pose), and
   * both fold up as they sit (`sit` 0 standing … 1 sitting). The scepter shows while the right hand `free`.
   */
  update(dt: number, t: number, walk: number, airborne: boolean, sit: number, step: number, free: boolean) {
    this.face?.update(dt);
    if (this.collar) this.collar.scale.z = 1 - sit * .35;
    const key = this.rig.root.position.toArray().map(n => n.toFixed(2)).join(',') + ':' + this.rig.root.rotation.y.toFixed(2);
    if (!sit) { this.seatKey = ''; this.seatFit = null; }
    else if (key !== this.seatKey || (!this.seatFit && (this.seatRetry -= dt) <= 0)) {
      this.seatKey = key; this.seatRetry = .5;
      this.seatFit = measureSeat(this.rig.root, this.rig.body.position.y / Math.max(sit, .001) + HIPS);
    }
    const fit = this.seatFit;
    // Body thickness is an avatar measurement; seat height, depth and back are furniture measurements.
    // Ordinary seats keep the shins outside the cushion; marked loungers extend the legs.
    const offset = fit ? Math.max(fit.backrest ? fit.back + .23 : (fit.back + fit.front) / 2, fit.front + .045 - .75) : 0;
    const thigh = fit?.recline ? .8 : fit ? THREE.MathUtils.clamp(fit.front - offset + .045, .18, .75) : .25;
    if (fit && sit) {
      this.rig.body.position.z = offset * sit;
      this.rig.body.position.y = THREE.MathUtils.lerp(this.rig.body.position.y, fit.height + .085 - HIPS, sit);
    }
    this.legs.update(sit, thigh, !!fit?.recline);
    this.cape?.pose(dt, t, walk, airborne, sit, step, fit);
    if (this.skirt) {
      // Swinging a little with their steps; sitting, gathered up into their lap.
      this.skirt.position.set(0, .56 - TORSO_Y, 0);
      this.skirt.rotation.x = Math.sin(step) * 0.06 * walk * (1 - sit);
      this.skirt.scale.set(1 + walk * 0.03 * (1 - sit), 1, 1);
      this.seatedRobe?.update(sit, thigh, fit?.recline?.angle ?? 0);
    }
    if (this.scepter) {
      this.scepter.visible = free;
      for (const grip of this.scepterGrip) grip.visible = sit < .5;
      // Upright whichever way the arm swings.
      this.scepter.rotation.x = -this.rig.armL.rotation.x;
      this.scepter.rotation.z = 0;
      // Across the lap, above the cloth. Cancel both arm rotations before laying it sideways.
      const standing = new THREE.Quaternion().setFromEuler(new THREE.Euler(-this.rig.armL.rotation.x, 0, 0));
      const seated = this.rig.armL.quaternion.clone().invert().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2));
      this.scepter.quaternion.copy(standing).slerp(seated, sit);
      const lap = new THREE.Vector3(.1, HIPS + .23, Math.min(thigh * .7, .3));
      this.rig.armL.updateMatrix(); lap.applyMatrix4(this.rig.armL.matrix.clone().invert());
      this.scepter.position.set(0, HAND, .04).lerp(lap, sit);
    }
    reclineKing(this.rig, fit, sit, this.skirt, this.scepter);
  }

  /** Takes it all off. */
  dispose() {
    this.disposed = true;
    this.clearParts();
    this.legs.dispose();
    if (this.replacedHead && this.baseHead.length) this.rig.head.add(...this.baseHead);
    this.baseHead = [];
    this.face = null;
  }

  private clearParts() {
    const materials = new Set<THREE.Material>();
    for (const o of this.parts) {
      o.removeFromParent();
      o.traverse((m) => {
        if (!(m instanceof THREE.Mesh)) return;
        m.geometry.dispose();
        for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
          if (mat.userData.kingOwned) materials.add(mat);
        }
      });
    }
    for (const mat of materials) mat.dispose();
    this.parts.length = 0;
    this.crown = null;
    this.cape = null;
  }
}

/**
 * The robes `name` wears as the one person the office crowns (`king`, see wearsKing), in the colour their
 * look picks in the wardrobe; null for anyone else, and for the king in another suit or in their own
 * clothes. No suit, or the king's or their own clothes picked, go by the character screen's outfit, as
 * before the wardrobe; robes picked in the wardrobe win over it.
 */
export function regaliaFor(name: string, look: Look, king: string): KingStyle | null {
  const { suit } = look;
  if (suit === undefined || suit === 'king' || suit === 'own') return wearsKing(name, look, king) ? KING : null;
  if (!wearsKing(name, { ...look, outfit: undefined }, king)) return null;
  return Object.hasOwn(ROBE_COLORS, suit) ? ROBE_COLORS[suit] : null;
}

/** Puts the king's robes on `person` if `name` is who this office crowns (see regaliaFor), or takes them off. */
export function crownIfKing(person: Person, name: string, look: Look, king = features.king) {
  person.setKing(regaliaFor(name, look, king));
}
