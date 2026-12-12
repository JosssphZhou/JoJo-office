import type { LiveTerminalClientMsg } from '../../../shared/protocol/live-terminal.js';
import { liveTerminals } from '../../live-terminal/index.js';
import type { FeatureHooks, HandlerMap } from './types.js';

export const liveTerminalHandlers = {
  'live.open': (ctx, c, msg) => { if (typeof msg.workerId === 'string') liveTerminals(ctx)?.open(c, msg.workerId); },
  'live.close': (ctx, c) => liveTerminals(ctx)?.close(c),
  'live.scroll': (ctx, c, msg) => { if (typeof msg.workerId === 'string') liveTerminals(ctx)?.scroll(c, msg.workerId, msg); },
  'live.image': (ctx, c, msg) => { if (typeof msg.workerId === 'string') liveTerminals(ctx)?.image(c, msg); },
  'live.watch': (ctx, c, msg) => { if (Array.isArray(msg.workerIds) && msg.workerIds.every(id => typeof id === 'string')) liveTerminals(ctx)?.watch(c, msg.workerIds); },
  'live.input': (ctx, c, msg) => {
    if (typeof msg.workerId !== 'string') return;
    if (typeof msg.data === 'string') liveTerminals(ctx)?.input(c, msg.workerId, msg.data);
    else if (Array.isArray(msg.keys) && msg.keys.every(k => typeof k === 'string')) liveTerminals(ctx)?.input(c, msg.workerId, msg.keys);
  },
} satisfies HandlerMap<LiveTerminalClientMsg>;

export const liveTerminalHooks: FeatureHooks = {
  leaving: (ctx, c) => () => liveTerminals(ctx)?.changedFloor(c),
  closed: (ctx, c) => liveTerminals(ctx)?.leave(c),
};
