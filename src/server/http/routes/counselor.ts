// The counselor's two routes (shared/counselor.ts): what the boss says to her, and what she said last.
// Only for the boss: she lives in herdr, so only an office watching herdr has her, and that office answers
// only its own page on this machine (herdr/mode.ts, herdr/policy.ts). A native office (where visitors on
// the LAN come in), another website, a request from elsewhere or the visitor office (which never has these
// routes) is refused. Off unless AGENT_OFFICE_COUNSELOR=1.
import { COUNSELOR_PATH, MAX_COUNSELOR_TEXT, type CounselorError } from '../../../shared/counselor.js';
import { counselorOf } from '../../counselor/index.js';
import { isHerdr, localObserver } from '../../herdr/mode.js';
import type { Ctx } from '../../office/context.js';
import { readLetterBody } from '../mailbox-body.js';
import { send } from '../util.js';
import type { Route, RouteRequest } from '../router.js';

const STATUS: Record<CounselorError, number> = { refused: 403, empty: 400, long: 413, unavailable: 503, away: 409, busy: 409, failed: 502 };
const answer = (res: RouteRequest['res'], reply: { ok: boolean; error?: CounselorError }) => send(res, reply.ok ? 200 : STATUS[reply.error ?? 'failed'], reply, { 'cache-control': 'no-store' });

/** The boss, and nobody else; a POST also only from this office's own page, as JSON. */
export function counselorAllowed(ctx: Ctx, req: RouteRequest['req'], post: boolean): boolean {
  if (!ctx.features.counselor || !isHerdr(ctx.cfg)) return false;
  if (!localObserver(req, ctx.cfg)) return false;
  if (!post) return true;
  if (req.headers.origin !== `${ctx.cfg.tls ? 'https' : 'http'}://${req.headers.host}`) return false;
  const site = req.headers['sec-fetch-site'];
  return (site === undefined || site === 'same-origin') && (req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase() === 'application/json';
}

export const counselorRoutes = {
  say: {
    method: 'POST',
    path: COUNSELOR_PATH.say,
    // counselorAllowed is the authentication for these routes.
    auth: 'public',
    async handle(ctx, { req, res }) {
      if (!counselorAllowed(ctx, req, true)) return answer(res, { ok: false, error: 'refused' });
      let raw: string;
      try {
        raw = await readLetterBody(req, MAX_COUNSELOR_TEXT * 4 + 1024);
      } catch {
        return answer(res, { ok: false, error: 'long' });
      }
      let body: { text?: unknown };
      try {
        body = JSON.parse(raw);
      } catch {
        return answer(res, { ok: false, error: 'empty' });
      }
      answer(res, await counselorOf(ctx).say(body && typeof body === 'object' ? body.text : undefined));
    },
  } satisfies Route,
  said: {
    method: 'GET',
    path: COUNSELOR_PATH.said,
    auth: 'public',
    async handle(ctx, { req, res, url }) {
      if (!counselorAllowed(ctx, req, false)) return answer(res, { ok: false, error: 'refused' });
      const gone = new AbortController();
      res.on('close', () => gone.abort());
      const after = url.searchParams.get('after');
      const reply = await counselorOf(ctx).said(after ?? undefined, gone.signal);
      if (!res.writableEnded && !res.destroyed) answer(res, reply);
    },
  } satisfies Route,
};
