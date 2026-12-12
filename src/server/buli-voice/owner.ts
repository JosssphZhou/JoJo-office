import type { IncomingMessage } from 'node:http';
import type { Session } from '../auth.js';
import type { Client } from '../office/client.js';
import type { Ctx } from '../office/context.js';
import { localObserver, localRequest } from '../herdr/mode.js';

/** Whether a request can come from the boss's own page on this computer, before its body is read: undefined when not.
 * Then `client(peer)` is that page's client, or undefined for a visitor, the LAN door or anyone else's peer id.
 * On this computer the owner's page is either an unsigned local observer or, when the office has a password (4610),
 * signed in as the admin or the desktop client: the same test the federation uses for the owner. */
export function buliOwner(ctx: Ctx, req: IncomingMessage, session: Session) {
  const observer = localObserver(req, ctx.cfg);
  if (!observer && !(localRequest(req, ctx.cfg) && ctx.meOf(session.account?.id).admin)) return undefined;
  const owns = (x: Client) => observer
    ? x.localObserver === true || (!!x.authenticated?.() && (x.admin || !!x.desktopName))
    : x.accountId === session.account?.id && x.admin && !!x.authenticated?.();
  return {
    client(peer: unknown): Client | undefined {
      const c = typeof peer === 'string' ? ctx.clients.get(peer) : undefined;
      return c && !c.out && !c.lanVisitor && !c.peer.visitor && owns(c) ? c : undefined;
    },
  };
}
