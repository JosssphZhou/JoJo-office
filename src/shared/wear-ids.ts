// The names of everything the wardrobe can put on someone, and where each goes: a whole suit, or a
// piece in one of five slots. The server checks a look against this list (see sanitizeLook in
// avatar.ts), so a name that isn't here, or is here for another slot, is never worn. What each name
// looks like is in client/world/character/wear-catalog.ts, which has an entry for every name here.

/** Where a piece goes on someone: on the head, on the face, on the back, in the left hand, in the right hand. */
export const WEAR_SLOTS = ['head', 'face', 'back', 'handL', 'handR'] as const;
export type WearSlot = (typeof WEAR_SLOTS)[number];

/** A whole suit, or the slot a piece goes in. */
export type WearKind = 'suit' | WearSlot;

/** What someone has on in each slot: a name from WEAR_IDS for that slot, or nothing. */
export type Wear = Partial<Record<WearSlot, string>>;

/** Every name the wardrobe has, with its kind. Add a line for each new suit or piece. */
export const WEAR_IDS = {
  king: 'suit',
  own: 'suit',
  coffee: 'handR',
  warlock: 'suit',
  santa: 'suit',
  'robe-black-gold': 'suit',
  'robe-blue-silver': 'suit',
  'robe-white-gold': 'suit',
  'robe-emerald': 'suit',
  doctor: 'suit',
  athlete: 'suit',
  bathrobe: 'suit',
  dj: 'suit',
  'cape-red': 'back',
  'cape-black': 'back',
  'cape-blue': 'back',
  'cape-green': 'back',
  'cat-ears': 'head',
  'dog-ears': 'head',
  'bunny-ears': 'head',
  'knight-helmet': 'head',
  'bear-hat': 'head',
  'party-hat': 'head',
  'top-hat': 'head',
  beret: 'head',
  'chef-hat': 'head',
  goggles: 'face',
  'round-glasses': 'face',
  'square-glasses': 'face',
  aviators: 'face',
  'heart-glasses': 'face',
  monocle: 'face',
  backpack: 'back',
  sword: 'handR',
  shield: 'handL',
  staff: 'handR',
  wand: 'handR',
  bow: 'handL',
  'beer-mug': 'handL',
  book: 'handL',
  potion: 'handL',
} as const satisfies Record<string, WearKind>;

export type WearId = keyof typeof WEAR_IDS;

/** Whether `id` is one of the wardrobe's names, of kind `kind` (only its own names: not "constructor"). */
export function isWear(id: unknown, kind: WearKind): id is WearId {
  return typeof id === 'string' && Object.hasOwn(WEAR_IDS, id) && WEAR_IDS[id as WearId] === kind;
}
