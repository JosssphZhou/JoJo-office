// What a floor's board robots show: its open pull requests, its open work items, and the tasks being
// dispatched to its employees (see server/boardbots/). Read-only, and not under /api/, which the herdr
// observer shuts (see herdr/policy.ts).
import { isBotKind } from '../../../shared/boardbots.js';
import { boardBotsOf } from '../../boardbots/index.js';
import { send } from '../util.js';
import type { Route } from '../router.js';

export const boardBotsRoutes = {
  board: {
    method: 'GET',
    path: '/boardbots',
    auth: 'session',
    async handle(ctx, { res, url }) {
      const kind = url.searchParams.get('kind');
      if (!isBotKind(kind)) return send(res, 400, { error: 'No such robot' });
      const floorId = url.searchParams.get('floor') ?? '';
      if (!ctx.floors.get(floorId)) return send(res, 404, { error: 'No such floor' });
      send(res, 200, await boardBotsOf(ctx).board(floorId, kind), { 'cache-control': 'no-store' });
    },
  },
} satisfies Record<string, Route>;
