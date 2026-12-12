import { awaySource } from '../../away/index.js';
import { localRequest } from '../../herdr/mode.js';
import type { Route } from '../router.js';
import { send } from '../util.js';

export const awayRoute: Route = {
  method: 'GET', path: '/away', auth: 'public',
  handle(ctx, { req, res }) {
    const away = awaySource(ctx);
    if (!away) return send(res, 404, { error: 'Not found' });
    if (!localRequest(req, ctx.cfg)) return send(res, 403, { error: 'This computer only' });
    return send(res, 200, away.status());
  },
};
