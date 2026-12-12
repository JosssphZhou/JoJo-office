import type { IncomingMessage } from 'node:http';
import type { WebSocket } from 'ws';
import type { Session } from '../auth.js';
import type { Ctx } from '../office/context.js';
import type { Client } from '../office/client.js';
import { localRequest, localObserver } from '../herdr/mode.js';

const pages = new WeakMap<WebSocket, { local: boolean; observer: boolean }>();
/** Record server-verified transport facts, never the name chosen in the URL. */
export function rememberBossHerdrPage(ctx: Ctx, ws: WebSocket, req: IncomingMessage) {
  if (ctx.features.bossHerdr) pages.set(ws, { local: localRequest(req, ctx.cfg), observer: localObserver(req, ctx.cfg) });
}
export function bossHerdrRequest(ctx: Ctx, req: IncomingMessage, session: Session): boolean {
  return ctx.features.bossHerdr && localRequest(req, ctx.cfg) &&
    (localObserver(req, ctx.cfg) || !!session.account && !!ctx.features.king && session.account.name === ctx.features.king);
}
export function bossHerdrClient(ctx: Ctx, c: Client): boolean {
  const page = pages.get(c.ws);
  if (!ctx.features.bossHerdr || c.out || !page?.local) return false;
  if (c.authenticated && !c.authenticated()) return false;
  if (page.observer) return true;
  const account = c.accountId && ctx.accounts.get(c.accountId);
  return !!c.authenticated && !!account && !!ctx.features.king && account.name === ctx.features.king;
}
