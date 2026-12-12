// The lobby's coin jar and capsule machine (client/features/gacha, server/gacha.ts): every pull request the
// office sees merged drops a coin in the jar, and the boss spends coins at the machine on a capsule with one of
// the dressing room's looks in it. Some looks are in the dressing room from the start; the rest are prizes,
// only to be picked there once the machine has given them, by anyone. The coins and what has been won are the
// office's own, kept on its server. Where they stand, and the rules and numbers both sides use.
import type { Look } from './avatar.js';
import { tableBoxes, tableOf, type FloorShape, type TableLayout } from './long-table.js';
import { WEAR_SLOTS, type WearId } from './wear-ids.js';

/** The floor they stand on: the real office's lobby. */
export const GACHA_FLOOR = 'herdr-all';

// ---- Where they stand: everything about it is in these three, the rest follows from them ----------

/**
 * The capsule machine and the coin jar, side by side with their backs to the west wall, under its middle window
 * between the machine room and the dressing corner, facing east into the floor: each stands on a footprint `size`
 * square round (x, z), its front turned `rotY` (0 = +z). The machine's body is `body` high with its glass dome's
 * middle `domeY` up; the jar's wooden base is `base` high.
 */
export const GACHA_MACHINE = { x: -17.62, z: -3.84, rotY: Math.PI / 2, size: 0.7, body: 1.1, domeY: 1.45, domeR: 0.33 } as const;
export const COIN_JAR = { x: -17.62, z: -3.06, rotY: Math.PI / 2, size: 0.7, base: 0.75 } as const;
/** Where you stand to use the machine, facing it (west): the press-E spot, just south of the machine room. */
export const GACHA_STAND: [x: number, z: number] = [-16.05, -3.84];

// ----------------------------------------------------------------------------------------------------

/** The middle of the front of `thing` (one of the two above), where you come up to it. */
export const frontOf = (thing: { x: number; z: number; rotY: number; size: number }): [x: number, z: number] => [thing.x + Math.sin(thing.rotY) * (thing.size / 2), thing.z + Math.cos(thing.rotY) * (thing.size / 2)];

/** What they take up on the floor: the walking grid keeps round each. */
export const GACHA_BOXES: readonly { name: string; minX: number; maxX: number; minZ: number; maxZ: number }[] = [GACHA_MACHINE, COIN_JAR].map((t, i) => ({
  name: i === 0 ? 'capsule machine' : 'coin jar',
  minX: t.x - t.size / 2,
  maxX: t.x + t.size / 2,
  minZ: t.z - t.size / 2,
  maxZ: t.z + t.size / 2,
}));

/**
 * Floor `floor`'s table as the office lays it out (herdr.ts): the real office's lobby has the machine and the jar,
 * unless a long table is set out there and its chairs would reach them (a lobby that seats people). The visitor
 * office never lays them out.
 */
export function gachaTable(floor: string, table: TableLayout): TableLayout {
  if (floor !== GACHA_FLOOR) return table;
  const chairs = tableBoxes(table).map((t) => ({ minX: t.minX - 0.8, maxX: t.maxX + 0.8, minZ: t.minZ - 2, maxZ: t.maxZ + 2 }));
  const clear = GACHA_BOXES.every((b) => chairs.every((c) => b.maxX <= c.minX || b.minX >= c.maxX || b.maxZ <= c.minZ || b.minZ >= c.maxZ));
  return clear ? { ...table, gacha: true } : table;
}

/** Whether they stand on a floor built as `shape`. */
export const gachaStands = (shape: FloorShape) => !!tableOf(shape)?.gacha;

/** What one draw costs (coins): at a landing or two an hour, all 27 prizes take about a week. */
export const GACHA_PRICE = 10;

/** How rare a prize is: 普通, 稀有, 很稀有. */
export type Rarity = 'common' | 'rare' | 'epic';

/** How likely a prize is against the others still in the machine, by its rarity. */
export const RARITY_WEIGHT: Record<Rarity, number> = { common: 6, rare: 3, epic: 1 };

/**
 * The looks in the dressing room from the start, some of every kind: the king's robes and your own clothes, the
 * coffee cup a coffee break puts in your hand, and the black and gold robes of the king's four.
 */
export const STARTER_LOOKS = ['king', 'own', 'bathrobe', 'athlete', 'robe-black-gold', 'party-hat', 'cat-ears', 'round-glasses', 'goggles', 'cape-red', 'backpack', 'coffee', 'beer-mug', 'book'] as const satisfies readonly WearId[];

type Starter = (typeof STARTER_LOOKS)[number];

/** Every other look is a prize, with its rarity: a look added to the wardrobe has to go in one list or the other. */
export const PRIZES: Record<Exclude<WearId, Starter>, Rarity> = {
  'robe-blue-silver': 'common',
  'robe-white-gold': 'common',
  'robe-emerald': 'common',
  'cape-black': 'common',
  'cape-blue': 'common',
  'cape-green': 'common',
  'dog-ears': 'common',
  'bunny-ears': 'common',
  beret: 'common',
  'chef-hat': 'common',
  'square-glasses': 'common',
  'heart-glasses': 'common',
  wand: 'common',
  potion: 'common',
  doctor: 'rare',
  warlock: 'rare',
  'top-hat': 'rare',
  'bear-hat': 'rare',
  aviators: 'rare',
  monocle: 'rare',
  sword: 'rare',
  shield: 'rare',
  staff: 'rare',
  bow: 'rare',
  dj: 'epic',
  santa: 'epic',
  'knight-helmet': 'epic',
};

export type PrizeId = keyof typeof PRIZES;

/** Whether `id` is one of the machine's prizes (only its own names: not "constructor"). */
export const isPrize = (id: unknown): id is PrizeId => typeof id === 'string' && Object.hasOwn(PRIZES, id);

/** Whether `id` can't be picked in the dressing room yet: a prize the machine hasn't given. */
export const lockedOut = (id: string | undefined, won: ReadonlySet<string>): boolean => !!id && isPrize(id) && !won.has(id);

/**
 * `next`, a look someone asked to change into, with every prize not won yet put back to what they had on (`was`)
 * in its place: the suit, or the piece in that slot. What they already have on stays on, won or not; once it's
 * off, it can't be put back on.
 */
export function wonLook(next: Look, was: Look, won: ReadonlySet<string>): Look {
  const look: Look = { ...next };
  if (lockedOut(next.suit, won) && next.suit !== was.suit) {
    if (was.suit) look.suit = was.suit;
    else delete look.suit;
  }
  const wear = { ...next.wear };
  for (const slot of WEAR_SLOTS) {
    if (!lockedOut(wear[slot], won) || wear[slot] === was.wear?.[slot]) continue;
    const kept = was.wear?.[slot];
    if (kept) wear[slot] = kept;
    else delete wear[slot];
  }
  if (WEAR_SLOTS.some((s) => wear[s])) look.wear = wear;
  else delete look.wear;
  return look;
}

/** How many coins short of a draw `coins` is (0 when there are enough). */
export const coinsShort = (coins: number) => Math.max(0, GACHA_PRICE - coins);

/** The prizes still in the machine: those not won yet. */
export const prizesLeft = (won: ReadonlySet<string>): PrizeId[] => (Object.keys(PRIZES) as PrizeId[]).filter((id) => !won.has(id));

/**
 * The prize a draw gives: one of those still in the machine, each as likely as its rarity's weight against the
 * rest, so every draw is something new. `roll(n)` is a whole number from 0 to n - 1. Undefined once it's empty.
 */
export function drawPrize(won: ReadonlySet<string>, roll: (n: number) => number): PrizeId | undefined {
  const left = prizesLeft(won);
  const total = left.reduce((sum, id) => sum + RARITY_WEIGHT[PRIZES[id]], 0);
  if (!total) return undefined;
  let at = roll(total);
  return left.find((id) => (at -= RARITY_WEIGHT[PRIZES[id]]) < 0) ?? left[left.length - 1];
}

/** How long a draw takes, from the coins flying into the machine to the capsule open in front of it (ms): one draw at a time. */
export const DRAW_MS = 2600;

/**
 * The jar's sizes: the one it's in for how many coins it has ever had (`earned`), from `from` up, never smaller
 * again; the glass's radius and height, and how many coins in it fill it.
 */
export const JAR_SIZES: readonly { from: number; radius: number; height: number; full: number }[] = [
  { from: 0, radius: 0.22, height: 0.55, full: 25 },
  { from: 26, radius: 0.28, height: 0.7, full: 60 },
  { from: 61, radius: 0.34, height: 0.9, full: 120 },
  { from: 121, radius: 0.4, height: 1.1, full: 250 },
];

/** Which of JAR_SIZES a jar that has had `earned` coins is. */
export const jarSize = (earned: number) => JAR_SIZES.reduce((at, s, i) => (earned >= s.from ? i : at), 0);

/** What someone arriving in the lobby is sent: the coins in the jar, how many it has ever had, and the prizes won so far. */
export interface GachaView {
  coins: number;
  earned: number;
  won: PrizeId[];
}

declare module './protocol/floors.js' {
  interface FloorView {
    /** The coin jar and the prizes won, in the real office's lobby only (missing elsewhere). */
    gacha?: GachaView;
  }
}
