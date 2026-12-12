import { exchangeDesktopToken } from '../../desktop-login/index.js';
import { localRequest } from '../../herdr/mode.js';
import { str } from '../../office/input.js';
import { readBody, send } from '../util.js';
import type { Route } from '../router.js';

export const desktopLoginRoute: Route = {
  method: 'POST', path: '/desktop-login', auth: 'public',
  async handle(ctx, { req, res }) {
    res.setHeader('cache-control', 'no-store');
    if (!localRequest(req, ctx.cfg)) return send(res, 403, { error: 'This computer only' });
    if (!ctx.auth.allowAttempt(req.socket.remoteAddress ?? '')) return send(res, 429, { error: 'Too many attempts' });
    let token: string;
    try { token = str(JSON.parse(await readBody(req, 1024)).token, 128); }
    catch { return send(res, 400, { error: 'Bad request' }); }
    const session = exchangeDesktopToken(ctx, token);
    if (!session) return send(res, 410, { error: 'Desktop sign-in unavailable' });
    ctx.auth.recordSuccess(req.socket.remoteAddress ?? '');
    return send(res, 200, { ok: true, name: ctx.features.king }, { 'set-cookie': ctx.auth.cookie(req, session, false) });
  },
};
