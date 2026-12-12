// The lobby's dice table (shared/dice.ts): E there throws the dice for everyone on the floor, visitors too.
import { DICE_EVERY_MS } from '../../../shared/dice.js';
import type { DiceClientMsg } from '../../../shared/protocol.js';
import { lastThrow, throwDice } from '../../dice.js';
import { throttle } from '../../office/client.js';
import type { HandlerMap, ViewPieces } from './types.js';

export const diceHandlers = {
  'dice.roll'(ctx, c) {
    const floor = ctx.floorOf(c);
    if (!floor || !throttle(c, 'dice.roll', DICE_EVERY_MS)) return;
    const thrown = throwDice(floor, c.peer);
    if (thrown) ctx.toFloor(floor, { t: 'dice.rolled', ...thrown });
  },
} satisfies HandlerMap<DiceClientMsg>;

/** The floor's last throw, for whoever walks in: they find the dice as they landed. */
export const diceView: ViewPieces['dice'] = (_ctx, floor) => lastThrow(floor);
