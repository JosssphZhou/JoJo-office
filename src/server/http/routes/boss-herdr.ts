import { BOSS_HERDR, BOSS_HERDR_STATUS } from '../../../shared/protocol/boss-herdr.js';
import { localObserver, localRequest } from '../../herdr/mode.js';
import { bossHerdr } from '../../boss-herdr/index.js';
import { bossHerdrRequest } from '../../boss-herdr/access.js';
import type { Route } from '../router.js';
import { send } from '../util.js';
export const bossHerdrRoute: Route = {
  method: 'GET', path: BOSS_HERDR_STATUS, auth: 'public',
  handle(ctx, { req, res }) {
    if (!localRequest(req, ctx.cfg)) return send(res, 403, { ok: false, error: 'refused' });
    const session = ctx.auth.fromRequest(req) ?? (localObserver(req, ctx.cfg) ? {} : undefined);
    if (!session) return send(res, 401, { ok: false, error: 'refused' });
    if (!bossHerdrRequest(ctx, req, session)) return send(res, 403, { ok: false, error: 'refused' });
    return send(res, 200, { ok: true, target: BOSS_HERDR, running: bossHerdr(ctx)?.running() ?? false });
  },
};
