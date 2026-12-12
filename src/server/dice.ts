// The dice on the lobby's table (shared/dice.ts): the office throws them, so everyone on the floor sees the same
// throw. Shared by the office and the visitor office: it keeps each floor's last throw, in memory only, for whoever
// walks in after it.
import { randomInt } from 'node:crypto';
import { DICE_FLOOR, DICE_ROLL_MS, DICE_TABLE, type DiceThrow } from '../shared/dice.js';

/** Each floor's last throw, by the floor itself (the office's or the visitor office's): while it's tumbling, nobody throws again. */
const lastThrows = new WeakMap<object, DiceThrow>();

/**
 * A throw of the dice on `floor` by `by`, standing where they are: the faces they land on, a seed for how they
 * tumble on the way, which way the thrower is from the table's middle, so the dice come from their side of it, and
 * when. It becomes the floor's last throw. Nothing on a floor without the table, or while the last throw there is
 * still tumbling: one pair of dice, one throw at a time.
 */
export function throwDice(floor: { id: string }, by: { x: number; z: number; name: string }, now = Date.now(), pick: (n: number) => number = randomInt): DiceThrow | undefined {
  if (floor.id !== DICE_FLOOR) return undefined;
  const last = lastThrows.get(floor);
  if (last && last.at + DICE_ROLL_MS > now) return undefined;
  const from = Math.round(Math.atan2(by.x - DICE_TABLE.x, by.z - DICE_TABLE.z) * 100) / 100;
  const thrown: DiceThrow = { faces: [pick(6) + 1, pick(6) + 1], seed: pick(0x7fffffff), from, by: by.name, at: now };
  lastThrows.set(floor, thrown);
  return thrown;
}

/** The last throw on `floor`, for whoever walks in after it: nothing before the first, nor off the lobby. */
export const lastThrow = (floor: object | undefined): DiceThrow | undefined => (floor ? lastThrows.get(floor) : undefined);
