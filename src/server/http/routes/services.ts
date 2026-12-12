// The web servers the workers are running, for `agent-office tunnel` (tunnel/), which opens each
// one on the computer it runs on.
import type { Ctx } from '../../office/context.js';
import { isHerdr } from '../../herdr/mode.js';
import { FORWARDS_PATH, type ForwardList } from '../../tunnel/wire.js';
import { send } from '../util.js';
import type { Route } from '../router.js';

/** Every floor's: a port is the machine's, whichever floor its worker sits on. */
function forwards(ctx: Ctx): ForwardList {
  const items = ctx.services.list().map((s) => {
    // A herdr floor's servers belong to a project folder, not to a worker.
    const floor = s.floor ? ctx.floors.get(s.floor) : ctx.workerFloor(s.workerId);
    return { port: s.port, title: s.title || s.command, command: s.command, worker: floor?.workers.get(s.workerId)?.name, floor: floor?.def.name };
  });
  return { port: ctx.cfg.port, items };
}

export const serviceRoutes = {
  forwards: {
    method: 'GET',
    path: FORWARDS_PATH,
    auth: 'session',
    handle: async (ctx, { res }) => {
      // The herdr office's list is looked at again unless it is fresh (herdr/services.ts); the workers' is kept up to date by its timer.
      if (isHerdr(ctx.cfg)) await ctx.services.scan();
      send(res, 200, forwards(ctx));
    },
  },
} satisfies Record<string, Route>;
