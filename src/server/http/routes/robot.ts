import { createHash } from 'node:crypto';
import { ROBOT_PATH, MAX_ROBOT_TEXT, type RobotReply } from '../../../shared/robot.js';
import { localObserver, localRequest } from '../../herdr/mode.js';
import { robotOf } from '../../robot/index.js';
import { readLetterBody } from '../mailbox-body.js';
import { send } from '../util.js';
import type { Route, RouteRequest } from '../router.js';
import type { Ctx } from '../../office/context.js';

const STATUS = { refused: 403, empty: 400, long: 413, offline: 409, unavailable: 503, failed: 502, busy: 429, expired: 410 };
const answer = (res: RouteRequest['res'], reply: RobotReply) => send(res, reply.ok ? 200 : STATUS[reply.error ?? 'failed'], reply, { 'cache-control': 'no-store' });

/** Local peer and exact host, no forwarded requests; observers may bypass login only on their own machine. */
function allowed(ctx: Ctx, req: RouteRequest['req'], post: boolean): boolean {
  if (!ctx.features.robot || !localRequest(req, ctx.cfg)) return false;
  if (!localObserver(req, ctx.cfg) && !ctx.auth.fromRequest(req)) return false;
  if (!post) return true;
  if (req.headers.origin !== `${ctx.cfg.tls ? 'https' : 'http'}://${req.headers.host}`) return false;
  const site = req.headers['sec-fetch-site'];
  return (site === undefined || site === 'same-origin') && (req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase() === 'application/json';
}

function post(action: 'send' | 'say'): Route {
  return {
    method: 'POST', path: ROBOT_PATH[action], auth: 'public',
    async handle(ctx, { req, res }) {
      if (!allowed(ctx, req, true)) return answer(res, { ok: false, error: 'refused' });
      let body: Record<string, unknown>;
      let raw: string;
      try { raw = await readLetterBody(req, MAX_ROBOT_TEXT * 4 + 1024); }
      catch { return answer(res, { ok: false, error: 'long' }); }
      try { body = JSON.parse(raw); }
      catch { return answer(res, { ok: false, error: 'empty' }); }
      if (!body || typeof body !== 'object' || Array.isArray(body)) return answer(res, { ok: false, error: 'empty' });
      const owner = localObserver(req, ctx.cfg) ? 'local-observer' : createHash('sha256').update(req.headers.cookie ?? '').digest('hex');
      const corner = robotOf(ctx);
      answer(res, await (action === 'send' ? corner.send(body.text, owner) : corner.say(body.replyId, owner)));
    },
  };
}
export const robotRoutes = {
  status: { method: 'GET', path: ROBOT_PATH.status, auth: 'public', async handle(ctx, { req, res }) {
    if (!allowed(ctx, req, false)) return answer(res, { ok: false, error: 'refused' });
    send(res, 200, await robotOf(ctx).status(), { 'cache-control': 'no-store' });
  } } satisfies Route,
  send: post('send'), say: post('say'),
};
