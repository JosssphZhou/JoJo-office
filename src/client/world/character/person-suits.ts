import * as THREE from 'three';
import type { Wear, WearSlot } from '../../../shared/wear-ids';
import { ballMesh } from '../../features/basketball/world';
import { mesh, toon } from '../toon';
import { KING } from './king-style';
import { Cape } from './person-cape';
import { coffeeMug } from './props';
import { worn, type PersonRig } from './rig';
import { closedBook, glowStick, headband, mortarboard, partyHat, sashKnot, sunglasses } from './suit-pieces';
import { CAPES, own } from './suits';

// What a suit puts on besides robes or a holiday costume (see suits.ts): an athlete's vest, bare arms,
// shorts and trainers, headband and ball; a DJ's party hat, sunglasses and glow sticks; the doctor's
// mortarboard and book; the bathrobe's sash and coffee. Each piece gives way to whatever is worn in its
// slot, and what's in a hand to whatever else that hand holds. And a cape from the wardrobe on anyone
// not in robes, which have their own (see KingOutfit.setCape).

/** Where things are on a person (see Person's constructor): the torso's middle, and down an arm or a leg. */
const TORSO_Y = 0.72;
const LIMB_MID = -0.16;
const HAND = -0.38;
const FOOT = -0.36;

/** The athlete's colours: a blue vest and shorts with white trim, and white trainers. */
const VEST = '#1f6fd1';
const WHITE = '#fffaf3';

interface Piece {
  object: THREE.Object3D;
  /** The slot it's in, whose piece it gives way to; null for the suit's own body (the vest, the shorts). */
  slot: WearSlot | null;
  /** Something in a hand: the arm it's on, whose hand holds nothing else while it shows. */
  arm?: THREE.Object3D;
  /** Kept upright however the arm swings, as a mug is on a coffee break. */
  upright?: boolean;
  /** A glow stick's glow, pulsing, and its colour at the brightest. */
  glow?: { material: THREE.MeshBasicMaterial; color: THREE.Color };
}

/** Whether something under `o` shows. */
const shows = (o: THREE.Object3D): boolean => o.visible && ((o as THREE.Mesh).isMesh || o.children.some(shows));

export class SuitOutfit {
  private pieces: Piece[] = [];
  /** The pieces' own objects, which a hand holding them doesn't count as holding something else. */
  private mine = new Set<THREE.Object3D>();
  /** The suit whose pieces are on (see set). */
  kind: string | null = null;
  private wear: Wear | undefined;
  /** The trousers, hidden under the athlete's shorts. */
  private hidden: THREE.Object3D[] = [];
  private cape: { id: string; cape: Cape; collar: THREE.Object3D } | null = null;

  constructor(private rig: PersonRig, private skin: THREE.Material) {}

  /** Whether a hat of the suit's is on, which hair sticking up would poke through. */
  get hat(): boolean {
    return this.pieces.some((p) => p.slot === 'head' && p.object.visible && p.object.userData.hat);
  }

  /** Puts on `suit`'s pieces (a suit without any, or null, takes them off), each while `wear` has nothing in its slot. */
  set(suit: string | null, wear: Wear | undefined) {
    this.wear = wear;
    if (suit !== this.kind) {
      this.clear();
      this.kind = suit;
      if (suit === 'athlete') this.athlete();
      else if (suit === 'dj') this.dj();
      else if (suit === 'doctor') this.doctor();
      else if (suit === 'bathrobe') this.bathrobe();
    }
    this.mine = new Set(this.pieces.map((p) => p.object));
    for (const p of this.pieces) if (!p.arm) p.object.visible = this.free(p);
  }

  /** Whether nothing is worn in `p`'s slot. */
  private free(p: Piece): boolean {
    return !p.slot || !this.wear?.[p.slot];
  }

  /** A cape from the wardrobe on their back (a name from CAPES), or none: for anyone not in robes. */
  setCape(id: string | null) {
    const colors = own(CAPES, id);
    if ((colors ? id : null) === (this.cape?.id ?? null)) return;
    if (this.cape) {
      this.cape.cape.dispose();
      this.cape.collar.removeFromParent();
      this.cape.collar.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
      this.cape = null;
    }
    if (!colors || !id) return;
    const cape = new Cape({ ...KING, capeColor: colors.outer, capeLining: colors.lining });
    // A rolled collar of the same velvet round the neck, over the cape's top edge, fastened with a gold clasp.
    const collar = new THREE.Group();
    const roll = mesh(new THREE.TorusGeometry(0.235, 0.045, 10, 32), toon(colors.outer), 0, 0, 0);
    roll.rotation.x = Math.PI / 2;
    collar.add(roll, mesh(new THREE.SphereGeometry(0.04, 12, 10), toon('#e9b949'), 0, -0.01, 0.27));
    collar.position.y = 1.03;
    this.rig.body.add(worn(cape.group), worn(collar));
    this.cape = { id, cape, collar };
  }

  /**
   * What's in the hands shows while they're `free` (see Person.update), holding nothing else, and not sat
   * down, as the wardrobe's pieces are (see WornPieces.update); the cape is posed.
   */
  update(dt: number, t: number, walk: number, airborne: boolean, sit: number, step: number, free: boolean) {
    for (const p of this.pieces) {
      if (!p.arm) continue;
      p.object.visible = this.free(p) && free && sit < 0.5 && !p.arm.children.some((c) => !this.mine.has(c) && !c.userData.wear && shows(c));
      if (p.upright) p.object.quaternion.copy(p.arm.quaternion).invert();
      if (p.glow) p.glow.material.color.copy(p.glow.color).multiplyScalar(0.75 + 0.25 * Math.sin(t * 5 + (p.arm === this.rig.armL ? 0 : 2)));
    }
    this.cape?.cape.pose(dt, t, walk, airborne, sit, step, null);
  }

  /** Hangs `object` off `on` as a piece in `slot` (see Piece). */
  private put(on: THREE.Object3D, object: THREE.Object3D, slot: WearSlot | null, extra: Partial<Piece> = {}) {
    object.traverse((o) => ((o as THREE.Mesh).castShadow = (o as THREE.Mesh).isMesh));
    on.add(worn(object));
    this.pieces.push({ object, slot, ...extra });
  }

  /** Puts `object` in a hand (`slot`), the fist at its middle (see suit-pieces.ts). */
  private hold(slot: 'handL' | 'handR', object: THREE.Object3D, extra: Partial<Piece> = {}) {
    // Forward is +z, so the right hand is on armL (see rig.ts).
    const arm = slot === 'handR' ? this.rig.armL : this.rig.armR;
    const fist = new THREE.Group();
    fist.position.y = HAND;
    fist.add(object);
    // Not worn: your first-person hands copy only what's worn on the arms, not what's in them.
    arm.add(fist);
    this.pieces.push({ object: fist, slot, arm, ...extra });
  }

  /** A hat on the head (`hat`: hair sticking up hides under it). */
  private onHead(object: THREE.Object3D, slot: WearSlot, hat: boolean) {
    object.userData.hat = hat;
    this.put(this.rig.head, object, slot);
  }

  private athlete() {
    const { torso, armL, armR, legL, legR } = this.rig;
    const vest = toon(VEST);
    const white = toon(WHITE);
    // The vest, over the shirt and a little bigger than it, white round the neck and the hem.
    this.put(torso, mesh(new THREE.CapsuleGeometry(0.274, 0.28, 6, 14), vest), null);
    for (const [r, tube, y] of [[0.19, 0.022, 1.05], [0.262, 0.018, 0.5]]) {
      const ring = mesh(new THREE.TorusGeometry(r, tube, 6, 28), white, 0, y - TORSO_Y, 0);
      ring.rotation.x = Math.PI / 2;
      this.put(torso, ring, null);
    }
    for (const arm of [armL, armR]) {
      // Bare arms (a little bigger than the sleeve under them, as a costume's sleeves are), and a white band round each wrist.
      this.put(arm, mesh(new THREE.CapsuleGeometry(0.09, 0.24, 4, 10), this.skin, 0, LIMB_MID, 0), null);
      this.put(arm, mesh(new THREE.CylinderGeometry(0.089, 0.089, 0.05, 16), white, 0, HAND + 0.075, 0), null);
    }
    for (const leg of [legL, legR]) {
      // The trousers off (they stay on the rig, out of sight, for later), for shorts, bare shins and trainers.
      for (const child of leg.children) if (child instanceof THREE.Mesh && child.visible) { child.visible = false; this.hidden.push(child); }
      this.put(leg, mesh(new THREE.CapsuleGeometry(0.108, 0.09, 4, 12), vest, 0, -0.04, 0), null);
      this.put(leg, mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.02, 16), white, 0, -0.12, 0), null);
      this.put(leg, mesh(new THREE.CapsuleGeometry(0.094, 0.16, 4, 10), this.skin, 0, -0.21, 0), null);
      const shoe = new THREE.Group();
      shoe.position.y = FOOT;
      const upper = mesh(new THREE.SphereGeometry(1, 16, 12), white, 0, 0.005, 0.045);
      upper.scale.set(0.095, 0.07, 0.145);
      const sole = mesh(new THREE.SphereGeometry(1, 16, 10), toon('#ef476f'), 0, -0.04, 0.045);
      sole.scale.set(0.1, 0.026, 0.15);
      shoe.add(upper, sole);
      this.put(leg, shoe, null);
    }
    this.onHead(headband(), 'head', false);
    const ball = ballMesh();
    (ball.material as THREE.Material).userData.own = true;
    ball.position.set(0, -0.05, 0.13);
    this.hold('handR', ball);
  }

  private dj() {
    this.onHead(partyHat(), 'head', true);
    this.onHead(sunglasses(), 'face', false);
    for (const [slot, color, side] of [['handR', '#39ff14', -1], ['handL', '#ff2bd6', 1]] as const) {
      const { group, glow } = glowStick(color, side);
      this.hold(slot, group, { glow: { material: glow, color: glow.color.clone() } });
    }
  }

  private doctor() {
    this.onHead(mortarboard(), 'head', true);
    this.hold('handR', closedBook());
  }

  private bathrobe() {
    // Tied a little off the middle, in front of the robe's belt (the modelled doublet stands out to z 0.35).
    const knot = sashKnot('#9fd0e3');
    knot.position.set(0.07, 0.57 - TORSO_Y, 0.36);
    this.put(this.rig.torso, knot, null);
    const cup = coffeeMug(1.3);
    // In front of the fist, its handle toward the hand (see Person's coffee break).
    cup.position.set(-0.02, -0.08, 0.1);
    cup.rotation.y = -Math.PI / 2;
    this.hold('handR', cup, { upright: true });
  }

  /** Takes the suit's pieces off and frees what was made for them (shared materials stay, see toon.ts). */
  private clear() {
    for (const { object } of this.pieces) {
      object.removeFromParent();
      object.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        m.geometry.dispose();
        for (const mat of Array.isArray(m.material) ? m.material : [m.material]) if (mat.userData.own) mat.dispose();
      });
    }
    this.pieces = [];
    for (const o of this.hidden) o.visible = true;
    this.hidden = [];
  }
}
