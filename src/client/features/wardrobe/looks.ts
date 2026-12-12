import type { Look } from '../../../shared/avatar';
import { lockedOut } from '../../../shared/gacha';
import { WEAR_SLOTS, type WearKind, type WearSlot } from '../../../shared/wear-ids';
import { tr } from '../../i18n';
import { WEAR_CATALOG, type WearCategory, type WearEntry } from '../../world/character/wear-catalog';

// What the dressing room's window lists and what picking one does to your look: the wardrobe's catalog
// (world/character/wear-catalog.ts) sorted into the window's tabs, and the look with it on. The king's
// robes and your own clothes are the look's `outfit`, as on the character screen; any other suit is its
// `suit`, which wins over the outfit; and each piece is in its slot of `wear`.

/** The window's tabs, down its left side, in order. */
export const TABS: readonly { id: WearCategory; name: () => string }[] = [
  { id: 'suit', name: () => tr('Outfits') },
  { id: 'head', name: () => tr('Hats and headwear') },
  { id: 'face', name: () => tr('On the face') },
  { id: 'back', name: () => tr('On the back') },
  { id: 'hand', name: () => tr('In hand') },
  { id: 'robe', name: () => tr('Robe colors') },
];

/** The two suits that are the outfit the character screen picks: the robes on the king, or their own clothes. */
const OUTFIT_SUITS = new Set(['king', 'own']);

/** The tab each kind of thing is in, unless its entry says another. */
const TAB_OF: Record<WearKind, WearCategory> = { suit: 'suit', head: 'head', face: 'face', back: 'back', handL: 'hand', handR: 'hand' };

/** The tab `item` is in: its own, or the one its kind says. */
export function categoryOf(item: WearEntry): WearCategory {
  return item.category ?? TAB_OF[item.kind];
}

/** What tab `tab` lists, in the catalog's order. The robe colors start with the king's own red robes. */
export function itemsIn(tab: WearCategory, catalog: readonly WearEntry[] = WEAR_CATALOG): WearEntry[] {
  const own = catalog.filter((i) => categoryOf(i) === tab);
  const king = catalog.find((i) => i.id === 'king');
  return tab === 'robe' && king && own.length ? [king, ...own] : own;
}

/**
 * The suit `look` has on: the one picked, or else the outfit, which is the robes on the king (unless they
 * picked their own clothes) and their own clothes on anyone else.
 */
export function suitOf(look: Look, king: boolean): string {
  if (look.suit && !OUTFIT_SUITS.has(look.suit)) return look.suit;
  return king && look.outfit !== 'own' ? 'king' : 'own';
}

/** Whether `item` is what `look` has on (in its slot, for a piece). */
export function wearing(look: Look, item: WearEntry, king: boolean): boolean {
  return item.kind === 'suit' ? suitOf(look, king) === item.id : look.wear?.[item.kind] === item.id;
}

/** Whether `item` does anything only on the king: the robes, in any color. */
export const forKingOnly = (item: WearEntry) => item.id === 'king' || categoryOf(item) === 'robe';

/**
 * Whether `item` can't be picked here yet: one of the lobby's capsule machine's prizes that it hasn't given (`won`,
 * null where there's no machine and nothing is locked). What `look` has on stays pickable, to take it off.
 */
export const locked = (item: WearEntry, look: Look, king: boolean, won: ReadonlySet<string> | null) => !!won && lockedOut(item.id, won) && !wearing(look, item, king);

/** `wear` without the pieces in `slots`: a new object, or nothing at all once it's empty. */
function without(wear: Look['wear'], slots: readonly WearSlot[]): Look['wear'] {
  const left = { ...wear };
  for (const slot of slots) delete left[slot];
  return WEAR_SLOTS.some((s) => left[s]) ? left : undefined;
}

/**
 * `look` with `item` picked, as a new look. The robes or your own clothes are the outfit (and no other
 * suit); another suit goes on over it, taking off the pieces in the slots it takes over; a piece goes in
 * its slot, and picked again comes off.
 */
export function pick(look: Look, item: WearEntry, king: boolean): Look {
  if (item.kind === 'suit') {
    const wear = without(look.wear, item.conflicts ?? []);
    if (OUTFIT_SUITS.has(item.id)) return { ...look, suit: undefined, outfit: item.id as 'king' | 'own', wear };
    return { ...look, suit: item.id, wear };
  }
  if (wearing(look, item, king)) return { ...look, wear: without(look.wear, [item.kind]) };
  return { ...look, wear: { ...look.wear, [item.kind]: item.id } };
}

/** `look` as it was before the dressing room: the outfit as it comes (the robes, on the king), no suit, nothing in any slot. */
export function plain(look: Look): Look {
  return { skin: look.skin, hair: look.hair, style: look.style };
}
