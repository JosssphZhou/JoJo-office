// The files behind a staff card's task: its brief and its handoff (see server/herdr/deliverables.ts).
// Not under /api/, which the herdr observer shuts (see herdr/policy.ts). Read-only: the page names an
// employee and the token the card was given with his task, never a path.
import { herdrSource } from '../../herdr.js';
import type { StaffDocReply } from '../../../shared/protocol.js';
import { send } from '../util.js';
import type { Route } from '../router.js';

const STATUS = { missing: 404, unavailable: 403, stale: 409 } as const;

export const staffRoutes = {
  doc: {
    method: 'GET',
    path: '/staff/doc',
    auth: 'session',
    async handle(ctx, { res, url }) {
      const { searchParams: q } = url;
      const which = q.get('k');
      const reply: StaffDocReply = which === 'task' || which === 'handoff' ? await herdrSource(ctx).document((q.get('w') ?? '').slice(0, 64), (q.get('t') ?? '').slice(0, 64), which) : { error: 'stale' };
      send(res, 'error' in reply ? STATUS[reply.error] : 200, reply, { 'cache-control': 'no-store' });
    },
  },
} satisfies Record<string, Route>;
