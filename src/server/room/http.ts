import type { SceneState } from './scene.js';
import { roomPath } from './path.js';
import type http from 'node:http';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { NO_FEATURES, withFeatures } from '../../shared/features.js';
import { withVisitor } from '../../shared/visitor.js';
import { send } from '../http/util.js';
import type { VisitorCtx } from '../visitor/context.js';
import { RoomStore, type Member, type RoomRole } from './store.js';
export const COOKIE = 'office_room';
export const cookieToken = (req: http.IncomingMessage) =>
  req.headers.cookie
    ?.split(';')
    .map((v) => v.trim())
    .find((v) => v.startsWith(COOKIE + '='))
    ?.slice(COOKIE.length + 1);
export function sameOrigin(req: http.IncomingMessage, secure: boolean) {
  try {
    const o = new URL(String(req.headers.origin));
    return o.host === req.headers.host && o.protocol === (secure ? 'https:' : 'http:');
  } catch {
    return false;
  }
}
interface HttpHost {
  scene: SceneState;
  store: RoomStore;
  secure: boolean;
  online(): boolean;
  changed(id: string): void;
  ctx(): VisitorCtx | undefined;
}
const body = async (req: http.IncomingMessage): Promise<Record<string, unknown>> => {
  if (!req.headers['content-type']?.startsWith('application/json')) throw Error('JSON required');
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 4096) throw Error('Body too large');
    chunks.push(chunk);
  }
  const data = JSON.parse(Buffer.concat(chunks).toString());
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('Invalid body');
  return data;
};
export function roomHttp(host: HttpHost) {
  const attempts = new Map<string, { n: number; at: number }>();
  const session = (member: Member | undefined) => ({
    member: member ?? null,
    canReadWork: !!member && host.store.canRead(member.id),
    requested: !!member && host.store.requests.has(member.id),
    publisherOnline: host.online(),
    sceneVersion: host.scene.version(),
  });
  const setCookie = (res: http.ServerResponse, token: string, age = 90 * 86400) =>
    res.setHeader(
      'set-cookie',
      `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${host.secure ? '; Secure' : ''}`,
    );
  async function api(req: http.IncomingMessage, res: http.ServerResponse, p: string) {
    res.setHeader('cache-control', 'no-store');
    res.setHeader('x-content-type-options', 'nosniff');
    const token = cookieToken(req),
      m = host.store.session(token);
    if (req.method === 'GET' && p === '/api/room/session') return send(res, 200, session(m));
    if (req.method === 'GET' && p === '/api/room/members') {
      if (m?.role !== 'owner') return send(res, 403, { error: 'Forbidden' });
      const ids = new Set([...(host.ctx()?.clients.values() ?? [])].map((c) => c.accountId));
      return send(res, 200, {
        members: host.store.members().map((member) => ({
          ...member,
          online: ids.has(member.id),
          canReadWork: host.store.canRead(member.id),
          requested: host.store.requests.has(member.id),
        })),
      });
    }
    if (!['POST', 'DELETE'].includes(req.method ?? '')) return send(res, 405, { error: 'Method not allowed' });
    if (!sameOrigin(req, host.secure)) return send(res, 403, { error: 'Origin rejected' });
    const data = await body(req);
    if (p === '/api/room/join' && req.method === 'POST') {
      const address = String(req.headers['cf-connecting-ip'] ?? req.socket.remoteAddress ?? '?').slice(0, 64),
        now = Date.now();
      for (const [key, a] of attempts) if (now - a.at > 600000) attempts.delete(key);
      const a = attempts.get(address) ?? { n: 0, at: now };
      attempts.set(address, a);
      if (++a.n > 20 || attempts.size > 10000) return send(res, 429, { error: 'Try later' });
      if (
        typeof data.token !== 'string' ||
        data.token.length > 100 ||
        typeof data.name !== 'string' ||
        !data.name.trim()
      )
        return send(res, 400, { error: 'Name and invitation required' });
      try {
        const joined = host.store.join(data.token, data.name);
        setCookie(res, joined.token, joined.member.role === 'visitor' ? 86400 : 90 * 86400);
        return send(res, 200, session(joined.member));
      } catch {
        return send(res, 403, { error: 'Invalid invitation' });
      }
    }
    if (!m) return send(res, 401, { error: 'Sign in required' });
    if (p === '/api/room/logout') {
      host.store.logout(token!);
      host.store.clearGrant(m.id);
      host.changed(m.id);
      setCookie(res, '', 0);
      return send(res, 200, { ok: true });
    }
    if (p === '/api/room/request') {
      if (!host.store.canRead(m.id)) host.store.requests.add(m.id);
      return send(res, 200, { ok: true });
    }
    if (m.role !== 'owner') return send(res, 403, { error: 'Forbidden' });
    if (p === '/api/room/invites')
      return send(
        res,
        200,
        typeof data.memberId === 'string'
          ? host.store.loginInvite(data.memberId)
          : host.store.invite(data.role as Exclude<RoomRole, 'owner'>),
      );
    if (typeof data.memberId !== 'string') return send(res, 400, { error: 'Member required' });
    if (p === '/api/room/grants') {
      if (typeof data.allow !== 'boolean') return send(res, 400, { error: 'Permission required' });
      if (
        data.allow &&
        ![...(host.ctx()?.clients.values() ?? [])].some((c) => c.accountId === data.memberId && c.ws.readyState === 1)
      )
        return send(res, 409, { error: 'Member is offline' });
      host.store.grant(data.memberId, data.allow);
      host.changed(data.memberId);
      return send(res, 200, { ok: true });
    }
    if (p === '/api/room/members') {
      if (req.method === 'DELETE') host.store.remove(data.memberId);
      else host.store.role(data.memberId, data.role as Exclude<RoomRole, 'owner'>);
      host.changed(data.memberId);
      return send(res, 200, { ok: true });
    }
    send(res, 404, { error: 'Not found' });
  }
  return (ctx: VisitorCtx, req: http.IncomingMessage, res: http.ServerResponse): boolean => {
    const p = roomPath(req.url);
    if (p === undefined) {
      send(res, 400, { error: 'Invalid request path' });
      return true;
    }
    if (p === '/api/whoami') {
      const member = host.store.session(cookieToken(req));
      send(
        res,
        200,
        {
          ok: true,
          me: {
            admin: false,
            visitor: true,
            ...(member ? { account: { id: member.id, name: member.name, role: 'member' } } : {}),
          },
        },
        { 'cache-control': 'no-store' },
      );
      return true;
    }
    if (p.startsWith('/api/room/')) {
      void api(req, res, p).catch(() => {
        if (!res.headersSent) send(res, 400, { error: 'Invalid request' });
      });
      return true;
    }
    if (/^\/(index|room)\.html\.(br|gz)$/.test(p)) {
      send(res, 404, { error: 'Not found' });
      return true;
    }
    if (p === '/' || p === '/index.html' || p === '/room.html') {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        send(res, 405, { error: 'Method not allowed' });
        return true;
      }
      if (p !== '/room.html' && !host.store.session(cookieToken(req))) {
        res
          .writeHead(302, {
            location: '/room.html',
            'cache-control': 'no-store',
          })
          .end();
        return true;
      }
      try {
        let html = readFileSync(path.join(ctx.publicDir, p === '/room.html' ? 'room.html' : 'index.html'), 'utf8');
        html = withVisitor(withFeatures(html, host.scene.value?.appearance ?? { ...NO_FEATURES })).replace(
          '</head>',
          `<script>globalThis.__OFFICE_ROOM__=true;globalThis.__OFFICE_ROOM_SCENE__=${JSON.stringify(host.scene.version())}</script></head>`,
        );
        res
          .writeHead(200, {
            'content-type': 'text/html; charset=utf-8',
            'cache-control': 'no-store',
            'x-frame-options': 'DENY',
            'referrer-policy': 'no-referrer',
            'x-content-type-options': 'nosniff',
          })
          .end(req.method === 'HEAD' ? '' : html);
      } catch {
        send(res, 404, { error: 'Client build missing' });
      }
      return true;
    }
    // Demo HTTP readers must never answer from their inherited demo internals.
    if (
      p.startsWith('/boardbots') ||
      p.startsWith('/linear/') ||
      p.startsWith('/staff/') ||
      p.startsWith('/meetings/') ||
      p === '/workboards'
    ) {
      send(res, 403, { error: 'Unavailable' });
      return true;
    }
    return false;
  };
}
