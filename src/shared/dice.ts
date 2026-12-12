// The dice table in the lobby (client/features/dice/, server/dice.ts): a round table with four chairs round it
// and a pair of dice on it. E at the table, or sitting at it, throws them. The office throws, so everyone on the
// floor, visitors too, sees the same dice tumble for two seconds and land on the same faces, with the throw
// floating over the table. Pure numbers both sides use: where it stands, what you bump into and walk round, its
// chairs, and how long a throw takes.
import type { TableLayout } from './long-table.js';

/** The floor it stands on: the lobby, of the herdr office and of the visitor office alike. */
export const DICE_FLOOR = 'herdr-all';

/**
 * The table: its middle in the open floor west of the main aisle, under the lamp that hung over the old desks
 * there (DESK_CLUSTERS), south of where the first long table's chairs reach. That's where a second long table
 * would go (TABLE.axes), but a lobby never seats that many: nobody in the herdr office's, the demo's three in
 * the visitor office's. A hexagonal top on one pedestal (Kenney's tableRound), `flat` from the middle to its
 * east and west sides and `corner` to its north and south points, `height` up.
 */
export const DICE_TABLE = { x: -6.1, z: 3, height: 0.74, flat: 0.69, corner: 0.8 } as const;

/**
 * The round rug of the lobby's play island (ZONES.play in shared/flow.ts): its middle and how far it reaches. The
 * table and its chairs stand on its south-east side; it lies wherever the table stands.
 */
export const ISLAND_RUG = { x: -7.2, z: 1.0, radius: 3.5 } as const;

/** A chair: how far from the table's middle its seat is, on a side and at a point; how wide and deep it stands; how high its seat is. */
export const DICE_CHAIR = { flatOut: 0.98, cornerOut: 1.08, size: 0.42, seat: 0.48 } as const;

/** The four chairs, north, east, south and west of the table, each turned to face it (`rotY`, 0 = +z). */
export const DICE_CHAIRS: readonly { id: string; x: number; z: number; rotY: number }[] = [
  { id: 'dice-chair-1', x: DICE_TABLE.x, z: DICE_TABLE.z - DICE_CHAIR.cornerOut, rotY: 0 },
  { id: 'dice-chair-2', x: DICE_TABLE.x + DICE_CHAIR.flatOut, z: DICE_TABLE.z, rotY: -Math.PI / 2 },
  { id: 'dice-chair-3', x: DICE_TABLE.x, z: DICE_TABLE.z + DICE_CHAIR.cornerOut, rotY: Math.PI },
  { id: 'dice-chair-4', x: DICE_TABLE.x - DICE_CHAIR.flatOut, z: DICE_TABLE.z, rotY: Math.PI / 2 },
];

/** What stands on the floor there, as boxes, and how high each goes: the table's top (its pedestal is under it) and each chair up to its seat. */
export const DICE_BOXES: readonly { name: string; minX: number; maxX: number; minZ: number; maxZ: number; top: number }[] = [
  { name: 'table', minX: DICE_TABLE.x - DICE_TABLE.flat, maxX: DICE_TABLE.x + DICE_TABLE.flat, minZ: DICE_TABLE.z - DICE_TABLE.corner, maxZ: DICE_TABLE.z + DICE_TABLE.corner, top: DICE_TABLE.height },
  ...DICE_CHAIRS.map((c) => ({ name: 'chair', minX: c.x - DICE_CHAIR.size / 2, maxX: c.x + DICE_CHAIR.size / 2, minZ: c.z - DICE_CHAIR.size / 2, maxZ: c.z + DICE_CHAIR.size / 2, top: DICE_CHAIR.seat })),
];

/** Where you stand to throw from your feet: between the north and east chairs, the side you come from the elevator. The press-E spot. */
export const DICE_STAND: [x: number, z: number] = [DICE_TABLE.x + 0.95, DICE_TABLE.z - 0.95];

/** How far from the table's middle E reaches it. */
export const DICE_REACH = 2.1;

/** How long the dice tumble before they land (ms), and how long the throw floats over the table once they have. */
export const DICE_ROLL_MS = 2000;
export const DICE_SHOW_MS = 8000;

/** The least time between two throws by one person (ms): a throw is still tumbling for most of it. */
export const DICE_EVERY_MS = 2500;

/** What the dice landed on, the first die's face and the second's, each 1 to 6. */
export type DiceFaces = [number, number];

/**
 * A throw of the dice, as the office tells the floor (dice.rolled) and, the floor's last one, whoever walks in after
 * it: who threw, the faces they landed on, the seed for how they tumbled, which way the thrower stood from the
 * table's middle (`from`, radians, 0 = +z), and when (`at`, ms since the epoch by the office's clock).
 */
export interface DiceThrow {
  faces: DiceFaces;
  seed: number;
  from: number;
  by: string;
  at: number;
}

declare module './protocol/floors.js' {
  interface FloorView {
    /** The floor's last throw of the dice, so whoever walks in finds them as they landed; missing off the lobby and before the first throw. */
    dice?: DiceThrow;
  }
}

/** Floor `floor`'s table as the office lays it out: the lobby has the dice table in the middle of its floor. */
export const diceTable = (floor: string, table: TableLayout): TableLayout => (floor === DICE_FLOOR ? { ...table, dice: true } : table);
