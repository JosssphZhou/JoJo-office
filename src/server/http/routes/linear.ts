// What a floor's whiteboard shows, from Linear (see server/linear/). Read-only, and not under /api/,
// which the herdr observer shuts (see herdr/policy.ts).
import { linearOf } from '../../linear/index.js';
import { send } from '../util.js';
import type { Route } from '../router.js';

export const linearRoutes = {
  board: {
    method: 'GET',
    path: '/linear/board',
    auth: 'session',
    async handle(ctx, { res, url }) {
      const floorId = url.searchParams.get('floor') ?? '';
      const floor = ctx.floors.get(floorId);
      if (!floor) return send(res, 404, { error: 'No such floor' });
      send(res, 200, (await linearOf(ctx)).board(floorId, floor.def.name), { 'cache-control': 'no-store' });
    },
  },
} satisfies Record<string, Route>;
