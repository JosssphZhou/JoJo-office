// The Windows machine room's state, for the page to draw the racks' lights from (see server/serverroom/).
// Not under /api/, which the herdr observer shuts (see herdr/policy.ts).
import { serverRoomOf } from '../../serverroom/index.js';
import { send } from '../util.js';
import type { Route } from '../router.js';

export const serverRoomRoutes = {
  status: {
    method: 'GET',
    path: '/serverroom/status',
    auth: 'session',
    handle: (ctx, { res }) => send(res, 200, serverRoomOf(ctx).state(), { 'cache-control': 'no-store' }),
  },
} satisfies Record<string, Route>;
