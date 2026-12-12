import type { PingSend } from '../../../shared/ping.js';
import { broadcastPing } from '../../ping/broadcast.js';
import { workersView } from './workers.js';
import type { HandlerMap } from './types.js';

export const pingHandlers = {
  'ping.send'(ctx, c, msg) { broadcastPing(ctx, c, msg, workersView(ctx, ctx.floorOf(c))); },
} satisfies HandlerMap<PingSend>;
