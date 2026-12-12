import { randomBytes } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { canReadTerminals, escort, visitorOf, type RulesCtx } from './policy.js';

function cookieName(req: IncomingMessage): string {
  const port = /:(\d+)$/.exec(req.headers.host ?? '')?.[1];
  return 'office-visitor' + (port ? '-' + port : '');
}
export function visitorToken(req: IncomingMessage): string | undefined {
  const COOKIE = cookieName(req);
  const value = req.headers.cookie?.split(';').map(v => v.trim()).find(v => v.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1);
  return value && /^[a-f0-9]{48}$/.test(value) ? value : undefined;
}
export function issueVisitorToken(req: IncomingMessage, res: ServerResponse) {
  if (!visitorToken(req)) res.setHeader('set-cookie', `${cookieName(req)}=${randomBytes(24).toString('hex')}; Path=/; HttpOnly; SameSite=Strict`);
}
export const terminalPath = (p: string) => p === '/api/search' || p.startsWith('/api/docs') || p === '/staff/doc' || p.startsWith('/api/term/') || p.startsWith('/api/changes/');
/** HTTP and WebSocket share an opaque cookie; a guessed connection id cannot grant access. */
export function visitorRequest(ctx: RulesCtx, req: IncomingMessage, res: ServerResponse, signedIn = false): boolean {
  let p: string;
  try { p = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname); } catch { return false; }
  if (!terminalPath(p)) return false;
  const token = visitorToken(req);
  const people = token ? [...ctx.clients.values()].filter(c => c.visitorToken === token && visitorOf(c)) : [];
  if (signedIn && people.length === 0) return false;
  if (people.length && people.every(canReadTerminals) && (req.method === 'GET' || req.method === 'HEAD')) return false;
  for (const c of people) if (!canReadTerminals(c)) escort(ctx, c);
  res.writeHead(403, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify({ error: 'Terminal access requires permission' }));
  return true;
}
