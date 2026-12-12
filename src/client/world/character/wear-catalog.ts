import type * as THREE from 'three';
import type { WEAR_IDS, WearId, WearSlot } from '../../../shared/wear-ids';
import { coffeeMug } from './props';
import { bunnyEars, catEars, dogEars } from './suit-pieces';
import type { WearModel } from './wear-models';

// What the wardrobe has, one entry for each name in shared/wear-ids.ts: whole suits, and the pieces
// that go in each of the five slots. The wardrobe draws its grid from this list, and person-wear.ts
// puts a piece on from its entry. New entries go at the end of the list.

/**
 * Where a piece sits in its slot, from where the slot puts it (see person-wear.ts): moved, turned (x,
 * y, z, in radians) and scaled, for a model made to another size.
 */
export interface WearFit {
  position?: [number, number, number];
  rotation?: [number, number, number];
  scale?: number;
  /**
   * On the king's own modelled head, on top of how everything there is fitted to it (PORTRAIT_HEAD):
   * scaled about the head's middle, and raised `y`.
   */
  portrait?: { scale?: number; y?: number };
}

/**
 * Which of the dressing room's tabs lists an entry (features/wardrobe): whole suits, hats and headwear,
 * on the face, on the back, in hand, and the king's robes in other colors.
 */
export type WearCategory = 'suit' | 'head' | 'face' | 'back' | 'hand' | 'robe';

interface Entry<Id extends WearId> {
  id: Id;
  /** A whole suit, or the slot the piece goes in: whatever shared/wear-ids.ts has for its name. */
  kind: (typeof WEAR_IDS)[Id];
  /** Its name, the English text looked up in the dictionaries (see docs/i18n.md). */
  name: string;
  /** A piece's model (registered in wear-models.ts), loaded the first time anyone has it on. */
  model?: WearModel;
  /** Or a piece made in code, of a few shapes. */
  build?: () => THREE.Object3D;
  /** For a model whose materials are only names (see blender/README.md): the color for each, as for palette(). */
  paint?: Record<string, string>;
  /** For a suit: the slots it takes over, whose pieces come off when it goes on. */
  conflicts?: WearSlot[];
  fit?: WearFit;
  /**
   * What of their own it puts away while it's on (see Wardrobe.putAway): the king's crown under a hat, his
   * cape under a cape, and hair that sticks up (spikes, a bun, curls) cut short under a hat.
   */
  hides?: ('crown' | 'cape' | 'hair')[];
  /** The dressing room's tab it's in, when that isn't the one its kind says (a suit in 'suit', a piece in its slot's, both hands in 'hand'). */
  category?: WearCategory;
}

/** An entry, its kind always the one shared/wear-ids.ts has for its name. */
export type WearEntry = { [Id in WearId]: Entry<Id> }[WearId];

export const WEAR_CATALOG: WearEntry[] = [
  { id: 'king', kind: 'suit', name: 'King' },
  { id: 'own', kind: 'suit', name: 'Own clothes' },
  // In the right fist, in front of it, its handle toward the hand, as on a coffee break (see Person).
  { id: 'coffee', kind: 'handR', name: 'Coffee cup', build: () => coffeeMug(1.4), fit: { position: [-0.02, -0.08, 0.1], rotation: [0, -Math.PI / 2, 0] } },
  // Whole suits (what each is made of is in suits.ts): holiday costumes worn any day, the king's robes in
  // other colours (only ever on the king, see crownIfKing), and suits cut from the robes or made of pieces.
  { id: 'warlock', kind: 'suit', name: 'Warlock robe', conflicts: ['head'] },
  { id: 'santa', kind: 'suit', name: 'Santa suit', conflicts: ['head'] },
  { id: 'robe-black-gold', kind: 'suit', name: 'Black and gold robes', category: 'robe' },
  { id: 'robe-blue-silver', kind: 'suit', name: 'Blue and silver robes', category: 'robe' },
  { id: 'robe-white-gold', kind: 'suit', name: 'White and gold robes', category: 'robe' },
  { id: 'robe-emerald', kind: 'suit', name: 'Emerald robes', category: 'robe' },
  { id: 'doctor', kind: 'suit', name: 'Doctor', conflicts: ['head', 'handR'] },
  { id: 'athlete', kind: 'suit', name: 'Athlete', conflicts: ['head', 'handR'] },
  { id: 'bathrobe', kind: 'suit', name: 'Bathrobe', conflicts: ['handR'] },
  { id: 'dj', kind: 'suit', name: 'DJ', conflicts: ['head', 'face', 'handL', 'handR'] },
  // The king's cape in four colours: posed with whoever wears it (person-cape.ts), not hung as a piece.
  { id: 'cape-red', kind: 'back', name: 'Red cape', hides: ['cape'] },
  { id: 'cape-black', kind: 'back', name: 'Black cape', hides: ['cape'] },
  { id: 'cape-blue', kind: 'back', name: 'Blue cape', hides: ['cape'] },
  { id: 'cape-green', kind: 'back', name: 'Green cape', hides: ['cape'] },
  // The ears stand where the crown's band goes, so it comes off for them.
  { id: 'cat-ears', kind: 'head', name: 'Cat ears', build: catEars, hides: ['crown'] },
  { id: 'dog-ears', kind: 'head', name: 'Dog ears', build: dogEars, hides: ['crown'] },
  { id: 'bunny-ears', kind: 'head', name: 'Bunny ears', build: bunnyEars, hides: ['crown'] },
  // Hats, glasses, a backpack and things to hold: models (see wear-models.ts) painted by material name.
  // A hat takes the crown's place, so it comes off under one, and hair that sticks up is cut short under it;
  // on the king's own head the knight's helmet is a size smaller and the top hat sits clear of his fringe.
  // The backpack goes over the king's cape (see person-wear.ts).
  { id: 'knight-helmet', kind: 'head', name: 'Knight helmet', model: 'wear-knight-helmet', hides: ['crown', 'hair'], fit: { portrait: { scale: 0.85, y: 0.04 } }, paint: { Steel: '#8d99a4' } },
  { id: 'bear-hat', kind: 'head', name: 'Bear hat', model: 'wear-bear-hat', hides: ['crown', 'hair'], paint: { Fur: '#8a6446', FurDark: '#6a4a33', FurLight: '#b89b7e', Teeth: '#fffaf3', Snout: '#e8c9a8', Ink: '#1d1d1d', Scar: '#c0504a' } },
  { id: 'party-hat', kind: 'head', name: 'Party hat', model: 'wear-party-hat', hides: ['crown', 'hair'], paint: { Paper: '#3a86ff', Stripe: '#ffbe0b', Pompom: '#ff4d8d' } },
  { id: 'top-hat', kind: 'head', name: 'Top hat', model: 'wear-top-hat', hides: ['crown', 'hair'], fit: { portrait: { y: 0.04 } }, paint: { Felt: '#26232b', Band: '#c1121f' } },
  { id: 'beret', kind: 'head', name: 'Beret', model: 'wear-beret', hides: ['crown', 'hair'], paint: { Felt: '#d1495b' } },
  { id: 'chef-hat', kind: 'head', name: 'Chef hat', model: 'wear-chef-hat', hides: ['crown', 'hair'], paint: { Cotton: '#fffaf3' } },
  { id: 'goggles', kind: 'face', name: 'Goggles', model: 'wear-goggles', paint: { Lens: '#ff9f1c', Strap: '#2b2d42' } },
  { id: 'round-glasses', kind: 'face', name: 'Round glasses', model: 'wear-round-glasses', paint: { Frame: '#e0a526', Tips: '#3a2a20' } },
  { id: 'square-glasses', kind: 'face', name: 'Square glasses', model: 'wear-square-glasses', paint: { Frame: '#26232b' } },
  { id: 'aviators', kind: 'face', name: 'Aviator sunglasses', model: 'wear-aviators', paint: { Frame: '#e0a526', Tips: '#3a2a20', Lens: '#2f3e46' } },
  { id: 'heart-glasses', kind: 'face', name: 'Heart glasses', model: 'wear-heart-glasses', paint: { Frame: '#ff4d8d', Lens: '#ffb3c8' } },
  { id: 'monocle', kind: 'face', name: 'Monocle', model: 'wear-monocle', paint: { Gold: '#ffcf3f' } },
  { id: 'backpack', kind: 'back', name: 'Backpack', model: 'wear-backpack', paint: { Leather: '#9a5b34', LeatherDark: '#6b3e22', Buckle: '#ffcf3f' } },
  { id: 'sword', kind: 'handR', name: 'Sword', model: 'wear-sword', paint: { Steel: '#a3afb8', Grip: '#7a3f26' } },
  { id: 'shield', kind: 'handL', name: 'Shield', model: 'wear-shield', paint: { Gold: '#ffcf3f', Red: '#d62828', White: '#fffaf3', Wood: '#7a5236' } },
  { id: 'staff', kind: 'handR', name: 'Magic staff', model: 'wear-staff', paint: { Wood: '#9a5a35', Steel: '#98a4ad', Orb: '#45c46a', OrbCore: '#c6ec5a', Wrap: '#2a8a8f' } },
  { id: 'wand', kind: 'handR', name: 'Magic wand', model: 'wear-wand', paint: { Wood: '#8f5232', Wrap: '#2a8a8f' } },
  { id: 'bow', kind: 'handL', name: 'Wooden bow', model: 'wear-bow', paint: { Wood: '#8c4f2e', String: '#f4e6d0', Wrap: '#2f7fd1' } },
  { id: 'beer-mug', kind: 'handL', name: 'Beer mug', model: 'wear-beer-mug', paint: { Wood: '#9a5a35', Steel: '#98a4ad', Foam: '#fff8ec' } },
  { id: 'book', kind: 'handL', name: 'Spellbook', model: 'wear-book', paint: { Cover: '#b01e5e', Leather: '#8a4a2b', Pages: '#f3efe4', Clasp: '#ffcf3f' } },
  { id: 'potion', kind: 'handL', name: 'Potion', model: 'wear-potion', paint: { Potion: '#ff4d8d', Cork: '#9a6a43' } },
];

export const WEAR_BY_ID: ReadonlyMap<string, WearEntry> = new Map(WEAR_CATALOG.map((e) => [e.id, e]));
