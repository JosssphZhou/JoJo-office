// The page asks /api/room/session every 15 seconds to find out whether this office is in a federated room
// (client/features/room). With federation on, federation/http.ts answers every /api/room/ path before any route
// here; without it, this route tells the owner there is no room, so the page stays quiet instead of logging a
// refusal each time. It answers the same people federation/http.ts lets through, and says nothing else.
import { localObserver, localRequest } from '../../herdr/mode.js';
import { send } from '../util.js';
import type { Route } from '../router.js';

export const roomRoutes = {
  noRoom: {
    method: 'GET',
    path: '/api/room/session',
    auth: 'session',
    handle: (ctx, { req, res, session }) => {
      const owner = session.account ? session.account.role === 'admin' : localObserver(req, ctx.cfg);
      if (!localRequest(req, ctx.cfg) || !owner) return send(res, 403, { error: 'Forbidden' });
      send(res, 200, { member: null, canReadWork: false, requested: false, publisherOnline: false });
    },
  },
} satisfies Record<string, Route>;
