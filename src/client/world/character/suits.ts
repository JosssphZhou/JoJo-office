import type { Theme } from '../../../shared/protocol';
import { BATHROBE, DOCTOR, ROBE_COLORS, type KingStyle } from './king-style';
import type { CapeColors } from './person-cape';

// What the wardrobe's whole suits and the pieces made here are made of (their names are in
// shared/wear-ids.ts, their entries in wear-catalog.ts): the king's robes in another colour (only ever on
// the king, see crownIfKing), the robes cut down into a doctor's gown or a bathrobe, a holiday costume
// worn any day, or pieces made in code (person-suits.ts). Each suit's own hat, glasses or thing in the
// hand gives way to whatever is worn in that slot.

/** `table`'s own entry for `id` (never one of every object's, like "constructor"), or undefined. */
export function own<T>(table: Readonly<Record<string, T>>, id: string | undefined | null): T | undefined {
  return id != null && Object.hasOwn(table, id) ? table[id] : undefined;
}

/** A suit cut from the king's robes, on anyone. */
export const ROBE_SUITS: Readonly<Record<string, KingStyle>> = { doctor: DOCTOR, bathrobe: BATHROBE };

/** A holiday costume (person-outfit.ts) worn any day, for the holiday it's from. */
export const COSTUME_SUITS: Readonly<Record<string, Theme>> = { warlock: 'halloween', santa: 'christmas' };

/** Suits with pieces made in code (person-suits.ts): over their own clothes (a DJ), a body of their own (an athlete), or the robes (a doctor, a bathrobe). */
export const PIECE_SUITS: readonly string[] = ['athlete', 'dj', 'doctor', 'bathrobe'];

/** The robe colours (the wardrobe's own tab for them): suits only the king can wear. */
export const ROBE_COLOR_IDS = Object.keys(ROBE_COLORS);

/** The king's cape in the wardrobe's four colours, worn on the back: over anyone's clothes, or in place of the king's own. */
export const CAPES: Readonly<Record<string, CapeColors>> = {
  'cape-red': { outer: '#b41f3d', lining: '#efbd73' },
  'cape-black': { outer: '#24212b', lining: '#b41f3d' },
  'cape-blue': { outer: '#2449a8', lining: '#dfe4ec' },
  'cape-green': { outer: '#177a5b', lining: '#efbd73' },
};
