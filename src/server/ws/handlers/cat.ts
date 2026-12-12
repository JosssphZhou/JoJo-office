// The cat on every floor.
import type { CatClientMsg } from '../../../shared/protocol.js';
import type { HandlerMap, ViewPieces } from './types.js';

export const catView: ViewPieces['cat'] = (_ctx, floor) => floor?.cat.view() ?? null;

export const catHandlers = {
  'cat.pet'(ctx, c) {
    ctx.floorOf(c)?.cat.pet(c.peer);
  },
} satisfies HandlerMap<CatClientMsg>;
