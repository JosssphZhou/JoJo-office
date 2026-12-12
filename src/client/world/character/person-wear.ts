import * as THREE from 'three';
import { WEAR_SLOTS, type Wear, type WearSlot } from '../../../shared/wear-ids';
import { loadModel, paintModel, palette } from '../models';
import type { PersonRig } from './rig';
import { WEAR_BY_ID, type WearEntry } from './wear-catalog';

// What the wardrobe has on someone in its five slots (see shared/wear-ids.ts), each piece hung off the
// part it moves with, like a holiday outfit (person-outfit.ts), so it walks, bows, sits and smokes with
// them. Each slot has a holder there, and a piece is made in its holder's frame (see WearFit):
// - head and face: the head's own frame, its middle (the head is a ball 0.34 round, the eyes at z 0.3);
// - back: the torso's own frame, its middle (the torso is 0.26 round, its back at z -0.26), moved back
//   over the king's cape (KING_CAPE_BACK), and put away while they sit, as it would go through the chair;
// - handL and handR: the fist, held upright however the arm swings, as a mug is on a coffee break, and
//   put away while the hands are busy (a cigarette, a book, a card, an emote) and while they sit.

/** The fist, down an arm from its shoulder (see Person's constructor). */
const HAND = -0.38;
const ONE = new THREE.Vector3(1, 1, 1);
const ZERO = new THREE.Vector3();

/**
 * Where what goes on the back sits over the king's cape, which flares out from his shoulders: moved down
 * and back, and tipped forward at the top (radians about x), so it lies on the cape's slope, clear of it
 * standing and walking.
 */
export const KING_CAPE_BACK = { position: new THREE.Vector3(0, -0.164, -0.308), tilt: Math.PI / 6 } as const;

/** How a holder's pieces fit a head other than theirs (see Wardrobe.headFit): scaled, and raised `y`. */
interface Fit {
  scale: THREE.Vector3;
  y: number;
}

/** How what's on the head and what's on the face fit a head other than theirs. */
export interface HeadFit {
  head: Fit;
  face: Fit;
}

/** What's in a slot: its name, and the piece once it has come in (a model takes a moment). */
interface Worn {
  id: string;
  piece: THREE.Object3D | null;
  /** Made in code (its geometry its own, to free), rather than a model's copy (its geometry shared). */
  built: boolean;
  /** Its height and size in the holder as its entry fits it (see WearFit), before any fit to the king's head. */
  base?: { y: number; scale: THREE.Vector3 };
}

/** A piece for `entry`: a copy of its model, or one made in code. */
async function make(entry: WearEntry): Promise<THREE.Object3D> {
  if (entry.model) return (await loadModel(entry.model)).scene;
  if (entry.build) return entry.build();
  throw new Error(`${entry.id} has neither a model nor a build`);
}

/** Takes a piece off, and frees the geometry it made for itself (its materials are shared, see toon.ts). */
function drop(worn: Worn) {
  worn.piece?.removeFromParent();
  if (worn.built) worn.piece?.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
  worn.piece = null;
}

export class WornPieces {
  private holders = new Map<WearSlot, THREE.Group>();
  private on = new Map<WearSlot, Worn>();
  /** Each hand's slot and its arm. Forward is +z, so the right hand is on armL (see rig.ts). */
  private hands: [WearSlot, THREE.Object3D][];
  /** How the head's and the face's holders fit the head on now (see fitHead); null, their own. */
  private headFit: HeadFit | null = null;
  /** Whether a cape hangs down their back, which what's on the back goes over (see fitBack). */
  private caped = false;
  /** Whether they're sat down, which puts away what's in the hands and on the back (see update). */
  private seated = false;

  constructor(private rig: PersonRig) {
    this.hands = [
      ['handL', rig.armR],
      ['handR', rig.armL],
    ];
  }

  /**
   * Whether something is in the right hand now, where the king's scepter goes: once it has come in, so one
   * that doesn't load leaves him his scepter, and not while they sit, when it's put away and his scepter
   * lies in his lap as it does with nothing in his hand.
   */
  get rightHand(): boolean {
    return !this.seated && !!this.on.get('handR')?.piece;
  }

  /**
   * What the pieces on put away of the king's own (see WearEntry.hides): his crown under a hat. Only once
   * each has come in and been hung, so the crown stays on while a hat is on its way, or if it never comes.
   */
  get hides(): Set<'crown' | 'cape' | 'hair'> {
    const out = new Set<'crown' | 'cape' | 'hair'>();
    for (const worn of this.on.values()) if (worn.piece) for (const h of WEAR_BY_ID.get(worn.id)?.hides ?? []) out.add(h);
    return out;
  }

  /** Called each time a piece has come in and been hung (see hides). */
  onIn: (() => void) | null = null;

  /** Puts on what `wear` has, leaving what's on already as it is. A name this page doesn't know is nothing. */
  set(wear: Wear | undefined) {
    for (const slot of WEAR_SLOTS) {
      const id = wear?.[slot];
      const entry = id ? WEAR_BY_ID.get(id) : undefined;
      const want = entry?.kind === slot ? entry : undefined;
      const now = this.on.get(slot);
      if (now?.id === want?.id) continue;
      if (now) {
        this.on.delete(slot);
        drop(now);
      }
      if (want) this.putOn(slot, want);
    }
  }

  private putOn(slot: WearSlot, entry: WearEntry) {
    const worn: Worn = { id: entry.id, piece: null, built: !entry.model };
    this.on.set(slot, worn);
    make(entry).then(
      (piece) => {
        worn.piece = piece;
        // Taken off again, or swapped for something else, before it came in.
        if (this.on.get(slot) !== worn) return drop(worn);
        const { position, rotation, scale } = entry.fit ?? {};
        if (position) piece.position.set(...position);
        if (rotation) piece.rotation.set(...rotation);
        if (scale) piece.scale.multiplyScalar(scale);
        worn.base = { y: piece.position.y, scale: piece.scale.clone() };
        if (entry.paint) paintModel(piece, palette(entry.paint));
        piece.traverse((o) => ((o as THREE.Mesh).isMesh ? ((o as THREE.Mesh).castShadow = true) : undefined));
        this.holder(slot).add(piece);
        this.fitPiece(slot, worn);
        this.onIn?.();
      },
      (err: unknown) => console.error(`${entry.id} didn't load`, err),
    );
  }

  /** The slot's holder on the rig (see the top of this file), made the first time something goes in it. */
  private holder(slot: WearSlot): THREE.Group {
    let holder = this.holders.get(slot);
    if (holder) return holder;
    holder = new THREE.Group();
    const { head, torso } = this.rig;
    const arm = this.hands.find(([s]) => s === slot)?.[1];
    if (arm) holder.position.y = HAND;
    (arm ?? (slot === 'back' ? torso : head)).add(holder);
    this.holders.set(slot, holder);
    if (slot === 'head' || slot === 'face') this.fit(slot, holder);
    if (slot === 'back') this.fitBack(this.caped);
    return holder;
  }

  /** Fits what's on the head and the face to the head on now: `fit` for the king's own modelled one, null for theirs. */
  fitHead(fit: HeadFit | null) {
    this.headFit = fit;
    for (const slot of ['head', 'face'] as const) {
      const holder = this.holders.get(slot);
      if (holder) this.fit(slot, holder);
      const worn = this.on.get(slot);
      if (worn) this.fitPiece(slot, worn);
    }
  }

  private fit(slot: 'head' | 'face', holder: THREE.Group) {
    holder.scale.copy(this.headFit?.[slot].scale ?? ONE);
    holder.position.y = this.headFit?.[slot].y ?? 0;
  }

  /** A piece on the king's own modelled head, fitted there by its own entry too (see WearFit.portrait), or as its entry has it. */
  private fitPiece(slot: WearSlot, worn: Worn) {
    if (!worn.piece || !worn.base) return;
    const king = this.headFit && (slot === 'head' || slot === 'face') ? WEAR_BY_ID.get(worn.id)?.fit?.portrait : undefined;
    worn.piece.position.y = worn.base.y + (king?.y ?? 0);
    worn.piece.scale.copy(worn.base.scale).multiplyScalar(king?.scale ?? 1);
  }

  /** Puts what's on the back over a cape hanging down it (see KING_CAPE_BACK), or against the back itself. */
  fitBack(caped: boolean) {
    this.caped = caped;
    const holder = this.holders.get('back');
    if (!holder) return;
    holder.position.copy(caped ? KING_CAPE_BACK.position : ZERO);
    holder.rotation.x = caped ? KING_CAPE_BACK.tilt : 0;
  }

  /**
   * Takes the head's holders off it for a moment, and returns what puts them back: the king's model
   * takes off whatever was on the head when the robes went on (see KingOutfit), and these aren't its.
   */
  offHead(): () => void {
    const off = (['head', 'face'] as const).flatMap((slot) => this.holders.get(slot) ?? []).filter((h) => h.parent === this.rig.head);
    for (const h of off) h.removeFromParent();
    return () => off.forEach((h) => this.rig.head.add(h));
  }

  /**
   * Holds what's in the hands upright however the arms swing, and only while the hands are `free` and
   * they aren't `seated`: sat down, a sword or a staff would go through the chair, and so would a backpack.
   */
  update(free: boolean, seated = false) {
    this.seated = seated;
    for (const [slot, arm] of this.hands) {
      const holder = this.holders.get(slot);
      if (!holder) continue;
      holder.visible = free && !seated;
      holder.quaternion.copy(arm.quaternion).invert();
    }
    const back = this.holders.get('back');
    if (back) back.visible = !seated;
  }
}
