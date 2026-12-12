import * as THREE from 'three';
import { HAIR_STYLES, SKIN_TONES, type Look } from '../../../shared/avatar';
import type { Theme } from '../../../shared/protocol';
import { WEAR_SLOTS } from '../../../shared/wear-ids';
import { UNDEAD_SKIN, santaHat, warlockHat } from '../costumes';
import { mesh, toon, toonUnique } from '../toon';
import { styleHair } from './person-hair';
import { CROWN_LIFT, KingOutfit, PORTRAIT_HEAD, type KingStyle } from './person-king';
import { SuitOutfit } from './person-suits';
import { undress } from './props';
import { WornPieces } from './person-wear';
import { worn, type PersonRig } from './rig';
import { CAPES, COSTUME_SUITS, PIECE_SUITS, ROBE_SUITS, own } from './suits';
import { WEAR_BY_ID } from './wear-catalog';

// A person dressed for a holiday, head to toe, to match the hands you see in first person (see
// world/hands.ts): for Halloween a warlock's hat and a purple robe with a ragged hem, a sash, dark
// trousers and pointed boots; for Christmas a Santa hat and suit, white fur trim, a black belt with a
// gold buckle, black boots and green mittens. It goes on over their own clothes (each piece a little
// bigger than what it covers), hung off the parts it moves with: the torso and legs (which you see
// looking down in first person, see person-first.ts), the arms and the head.

/** Where things are on a person (see Person's constructor): the torso's middle, and down an arm or a leg. */
const TORSO_Y = 0.72;
const LIMB_MID = -0.16;
const HAND = -0.38;
const FOOT = -0.36;

/** A tube, open at both ends, `top` to `bottom` round, its hem cut ragged into `teeth` points. */
function raggedSkirt(top: number, bottom: number, height: number, teeth: number, mat: THREE.Material): THREE.Mesh {
  const n = teeth * 2;
  const geo = new THREE.CylinderGeometry(top, bottom, height, n, 2, true);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    if (pos.getY(i) > -height / 2 + 0.001) continue;
    const k = Math.round(((Math.atan2(pos.getZ(i), pos.getX(i)) + Math.PI) / (Math.PI * 2)) * n);
    pos.setY(i, pos.getY(i) + (k % 2 ? 0.07 : k % 3 ? 0.02 : 0));
  }
  geo.computeVertexNormals();
  return mesh(geo, mat);
}

/** A capsule over a limb, from its pivot down, a little rounder than it. */
const sleeve = (r: number, mat: THREE.Material) => mesh(new THREE.CapsuleGeometry(r, 0.24, 4, 10), mat, 0, LIMB_MID, 0);

/** A band round something, `r` round, at `y`. */
function band(r: number, h: number, mat: THREE.Material, y: number): THREE.Mesh {
  return mesh(new THREE.CylinderGeometry(r, r, h, 24), mat, 0, y, 0);
}

/** A ring of fur round something, `r` round, at `y`. */
function fur(r: number, tube: number, y: number): THREE.Mesh {
  const m = mesh(new THREE.TorusGeometry(r, tube, 8, 24), toon('#fffaf3'), 0, y, 0);
  m.rotation.x = Math.PI / 2;
  return m;
}

/** What a person has on for a holiday (see set), and taking it off again. */
export class HolidayOutfit {
  private parts: THREE.Object3D[] = [];
  /** The costume's hat, which gives way to anything else on the head (see showHat). */
  private hat: THREE.Object3D | null = null;

  constructor(private rig: PersonRig) {}

  /** Dresses them for `theme`, or back in their own clothes (null). */
  set(theme: Theme | null) {
    undress(this.parts);
    this.hat = null;
    if (theme === 'halloween') this.warlock();
    else if (theme === 'christmas') this.santa();
    for (const p of this.parts) p.traverse((o) => ((o as THREE.Mesh).castShadow = true));
  }

  /** The hat on, or off for something else on the head. */
  showHat(on: boolean) {
    if (this.hat) this.hat.visible = on;
  }

  /** Whether a hat is on their head, which hair sticking up would poke through. */
  get hatOn(): boolean {
    return !!this.hat?.visible;
  }

  /** Hangs `o` off `on`. */
  private put(on: THREE.Object3D, o: THREE.Object3D) {
    on.add(worn(o));
    this.parts.push(o);
  }

  /** The torso's own mesh, which slims in first person: what goes round it goes on it. */
  private get torso(): THREE.Object3D {
    return this.rig.torso;
  }

  private warlock() {
    const { head, armL, armR, legL, legR } = this.rig;
    const robe = toon('#3b1d5a');
    // Its own material: double-sided, which toon's shared one for this colour mustn't become.
    const rags = toonUnique('#24123a');
    rags.side = THREE.DoubleSide;
    this.put(head, (this.hat = warlockHat()));
    this.put(this.torso, mesh(new THREE.CapsuleGeometry(0.272, 0.28, 6, 14), robe));
    // The robe's skirt, down to the shins, ragged at the hem.
    const skirt = raggedSkirt(0.27, 0.36, 0.42, 9, rags);
    skirt.position.y = 0.34 - TORSO_Y;
    this.put(this.torso, skirt);
    this.put(this.torso, band(0.28, 0.06, toon('#ff7b00'), 0.6 - TORSO_Y));
    for (const arm of [armL, armR]) {
      this.put(arm, sleeve(0.09, robe));
      const cuff = raggedSkirt(0.09, 0.115, 0.1, 5, rags);
      cuff.position.y = HAND + 0.07;
      this.put(arm, cuff);
    }
    for (const leg of [legL, legR]) {
      this.put(leg, sleeve(0.106, rags));
      // A pointed boot, its toe curled up.
      const boot = new THREE.Group();
      boot.position.y = FOOT;
      boot.add(mesh(new THREE.SphereGeometry(0.11, 12, 10), toon('#1d1d1d'), 0, 0, 0.02));
      const toe = mesh(new THREE.ConeGeometry(0.06, 0.2, 10), toon('#1d1d1d'), 0, 0.03, 0.16);
      toe.rotation.x = Math.PI / 2 - 0.35;
      boot.add(toe);
      this.put(leg, boot);
    }
  }

  private santa() {
    const { head, armL, armR, legL, legR } = this.rig;
    const red = toon('#d62828');
    this.put(head, (this.hat = santaHat()));
    this.put(this.torso, mesh(new THREE.CapsuleGeometry(0.272, 0.28, 6, 14), red));
    // White fur round the jacket's hem and down its front.
    this.put(this.torso, fur(0.27, 0.05, 0.4 - TORSO_Y));
    this.put(this.torso, mesh(new THREE.BoxGeometry(0.08, 0.5, 0.04), toon('#fffaf3'), 0, 0.74 - TORSO_Y, 0.262));
    this.put(this.torso, band(0.282, 0.075, toon('#1d1d1d'), 0.58 - TORSO_Y));
    this.put(this.torso, mesh(new THREE.BoxGeometry(0.11, 0.09, 0.03), toon('#ffd166'), 0, 0.58 - TORSO_Y, 0.285));
    for (const arm of [armL, armR]) {
      this.put(arm, sleeve(0.09, red));
      this.put(arm, fur(0.09, 0.035, HAND + 0.08));
      this.put(arm, mesh(new THREE.SphereGeometry(0.095, 12, 10), toon('#2a9d4b'), 0, HAND, 0));
    }
    for (const leg of [legL, legR]) {
      this.put(leg, sleeve(0.106, red));
      const boot = new THREE.Group();
      boot.position.y = FOOT;
      boot.add(mesh(new THREE.CylinderGeometry(0.115, 0.115, 0.16, 14), toon('#1d1d1d'), 0, 0.03, 0));
      boot.add(mesh(new THREE.SphereGeometry(0.1, 12, 10), toon('#1d1d1d'), 0, -0.03, 0.07));
      this.put(leg, boot);
    }
  }
}

/**
 * What a person has on over their own clothes, and the skin and hair under it. First to last: the king's
 * robes on the one person the office crowns (person-king.ts), who stays the king on a holiday; otherwise
 * a suit picked in the wardrobe (suits.ts): robes cut down into a gown, a holiday costume worn any day, or
 * a suit of pieces (person-suits.ts); otherwise, in their own clothes with nothing from the wardrobe on, the
 * holiday's costume, as every year. The wardrobe's pieces go over any of them (person-wear.ts).
 */
export class Wardrobe {
  private theme: Theme | null = null;
  private holiday?: HolidayOutfit;
  /** The costume it has on now. */
  private worn: Theme | null = null;
  /** The robes crownIfKing puts on the one person the office crowns, in the colour their look picks (see setKing). */
  private regalia: KingStyle | null = null;
  /** The robes on now: the king's, or a suit cut from them. */
  private robes: KingOutfit | null = null;
  /** A suit's own pieces, and a cape from the wardrobe on anyone not in robes. */
  private suit: SuitOutfit;
  /** The hair style built on the head now (see restyle), and the one their look has. */
  private styled = -1;
  private hairStyle = 0;
  /** The wardrobe's pieces (a hat, glasses, something in a hand), over whatever else they have on. */
  private pieces: WornPieces;
  /** A cape from the wardrobe on their back, or null (see dress). */
  private cape: string | null = null;
  /** Goes up whenever what's on their arms may have changed, so your first-person hands copy it again (see world/hands.ts). */
  version = 0;

  constructor(
    private rig: PersonRig,
    private skin: THREE.MeshToonMaterial,
    private hair: THREE.Group,
    private hairMat: THREE.MeshToonMaterial,
  ) {
    this.pieces = new WornPieces(rig);
    this.pieces.onIn = () => this.putAway();
    this.suit = new SuitOutfit(rig, skin);
  }

  /** How much higher what floats over their head (the name tag, a bubble) goes, to clear a crown. */
  get lift(): number {
    return this.robes?.crowned ? CROWN_LIFT : 0;
  }

  /** How what's worn on the head is fitted to it, if it's the king's own modelled head (see PORTRAIT_HEAD), or null. */
  get headFit(): typeof PORTRAIT_HEAD | null {
    return this.robes?.portrait ? PORTRAIT_HEAD : null;
  }

  /** The king's scepter, in their right hand, or null. */
  get scepter(): THREE.Object3D | null {
    return this.robes?.scepter ?? null;
  }

  /** Whether the wardrobe has put something in their right hand, which puts the scepter away (not while they sit, see WornPieces.rightHand). */
  get rightHandFull(): boolean {
    return this.pieces.rightHand;
  }

  /** The king measures the actual backrest in KingOutfit; ordinary avatars retain their pose. */
  get seatForward(): number { return 0; }
  get seatLegAngle(): number { return this.robes ? -Math.PI / 2 : -1.35; }
  get seatArmAngle(): number { return this.robes ? -.3 : -.55; }

  /** Dresses them for a holiday (null: back in their own clothes). */
  setTheme(theme: Theme | null, look: Look) {
    if (theme === this.theme) return;
    this.theme = theme;
    this.dress(look);
  }

  /** The king's robes in `style`, or off (null). */
  setKing(style: KingStyle | null, look: Look) {
    if (style === this.regalia) return;
    this.regalia = style;
    this.dress(look);
  }

  /** What goes on (see the top of the class), and the skin and hair under it as `look` has them. */
  dress(look: Look) {
    this.version++;
    this.hairStyle = look.style;
    const { suit, wear } = look;
    const picked = this.regalia ? null : (suit ?? null);
    const robe = this.regalia ?? own(ROBE_SUITS, picked) ?? null;
    const pieces = picked && PIECE_SUITS.includes(picked) ? picked : null;
    // What comes off goes first: the athlete's trousers come back before the robes' legs hide them (see KingLegs).
    const newRobes = robe !== (this.robes?.style ?? null);
    if (pieces !== this.suit.kind) this.suit.set(null, wear);
    if (newRobes) {
      this.robes?.dispose();
      const putBack = this.pieces.offHead();
      this.robes = robe ? new KingOutfit(this.rig, robe, this.skin, this.hairMat) : null;
      putBack();
      // The modelled robes come in a moment later, in place of the first ones, the king's own head with them.
      this.robes?.ready.then(() => {
        this.version++;
        this.pieces.fitHead(this.headFit);
      });
    }
    this.suit.set(pieces, wear);
    const cape = own(CAPES, wear?.back) ? (wear?.back ?? null) : null;
    this.cape = cape;
    this.suit.setCape(this.robes ? null : cape);
    // A cape from the wardrobe is posed with them, here and in the robes, not hung as a piece.
    this.pieces.set(cape ? { ...wear, back: undefined } : wear);
    this.pieces.fitHead(this.headFit);
    this.putAway();
    // The holiday's costume never goes over a suit or a piece from the wardrobe (two hats at once).
    const plain = (picked === null || picked === 'king' || picked === 'own') && !WEAR_SLOTS.some((slot) => wear?.[slot]);
    const costume = this.robes || pieces ? null : (own(COSTUME_SUITS, picked) ?? (plain ? this.theme : null));
    if (costume !== this.worn) (this.holiday ??= new HolidayOutfit(this.rig)).set((this.worn = costume));
    this.holiday?.showHat(!wear?.head);
    this.skin.color.set(SKIN_TONES[look.skin]);
    // The holiday's warlock is undead; one picked from the wardrobe keeps their own skin.
    if (costume === 'halloween' && !own(COSTUME_SUITS, picked)) this.skin.color.lerp(UNDEAD_SKIN, 0.7);
    this.restyle();
  }

  /**
   * Their hair as their look has it, but for what would stick up through what's on their head: spikes,
   * curls and a bun are cut short under the crown and under a hat from the wardrobe (once it has come in,
   * see WornPieces.hides), and hide under a costume's hat.
   */
  private restyle() {
    const style = HAIR_STYLES[this.hairStyle];
    const tall = style === 'Spiky' || style === 'Bun' || style === 'Curly';
    const cut = !!this.robes?.style.regalia || this.pieces.hides.has('hair');
    const want = cut && tall ? HAIR_STYLES.indexOf('Short') : this.hairStyle;
    if (want !== this.styled) styleHair(this.hair, this.hairMat, (this.styled = want));
    this.hair.visible = !tall || !(this.holiday?.hatOn || this.suit.hat);
  }

  /**
   * What's worn puts away of their own (see WearEntry.hides): the king's cape under a cape from the
   * wardrobe at once, and under a hat, only once it has come in (see WornPieces.hides), his crown and
   * anyone's hair that would stick up through it.
   */
  private putAway() {
    const hides = this.pieces.hides;
    for (const h of WEAR_BY_ID.get(this.cape ?? '')?.hides ?? []) hides.add(h);
    this.robes?.hideCrown(hides.has('crown'));
    // On the robes, a cape from the wardrobe is worn as their own cape, in its colours.
    this.robes?.setCape(own(CAPES, this.cape) ?? null, hides.has('cape'));
    // A backpack goes over the king's cape, or against their own back.
    this.pieces.fitBack(this.robes?.caped ?? false);
    this.restyle();
  }

  /** Poses the robes and the suit's pieces (see KingOutfit.update and SuitOutfit.update). */
  update(dt: number, t: number, walk: number, airborne: boolean, sit: number, step: number, free: boolean) {
    this.rig.torso.scale.z = 1 - (this.robes ? .2 * sit : 0);
    this.rig.head.position.z = this.robes ? .1 * sit : 0;
    this.pieces.update(free, sit >= 0.5);
    this.robes?.update(dt, t, walk, airborne, sit, step, free && !this.pieces.rightHand);
    this.suit.update(dt, t, walk, airborne, sit, step, free);
  }
}
