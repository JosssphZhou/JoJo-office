// The work boards on the north wall (server/workboards/). Real cards for the boss: a signed-in browser, or the
// office's own page on this machine (a local observer, docs/访客模式.md). A request carrying the visitor cookie of a
// visitor's connection, whatever else it carries, gets the demo boards and never a task of this machine. The LAN
// visitor entrance doesn't route here at all (lan-visitor/http.ts).
import type { IncomingMessage } from 'node:http';
import { WORK_BOARDS_PATH, demoWorkBoards } from '../../../shared/workboards.js';
import { localObserver } from '../../herdr/mode.js';
import type { Ctx } from '../../office/context.js';
import { visitorToken } from '../../visitor-rules/http.js';
import { visitorOf } from '../../visitor-rules/policy.js';
import { boardsOn, workBoardsOf } from '../../workboards/index.js';
import { send } from '../util.js';
import type { Route } from '../router.js';

/** Whether the request may see this machine's own cards: it is the boss's, by the same rule as the visitor rules. */
export function realReader(ctx: Pick<Ctx, 'auth' | 'cfg' | 'clients'>, req: IncomingMessage): boolean {
  const token = visitorToken(req);
  if (token && [...ctx.clients.values()].some((c) => c.visitorToken === token && visitorOf(c))) return false;
  return localObserver(req, ctx.cfg) || !!ctx.auth.fromRequest(req);
}

export const workBoardsRoutes = {
  boards: {
    method: 'GET',
    path: WORK_BOARDS_PATH,
    auth: 'session',
    async handle(ctx, { req, res }) {
      // A page asks for the floor it's on, whose project's cards it hangs (workboards/index.ts); without one, every card.
      const floor = new URL(req.url ?? '/', 'http://office').searchParams.get('floor');
      const real = realReader(ctx, req) ? workBoardsOf(ctx) : undefined;
      const boards = real ? await (floor ? boardsOn(ctx, real, floor) : real.read()) : demoWorkBoards(/^zh/i.test(req.headers['accept-language'] ?? '') ? 'zh' : 'en', Date.now());
      send(res, 200, boards, { 'cache-control': 'no-store' });
    },
  },
} satisfies Record<string, Route>;
