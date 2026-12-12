import type { ToCloud } from '../../shared/federation/protocol.js';
import type { VisitorCtx } from '../visitor/context.js';
import type { RoomStore, RoomRole } from './store.js';
export function federationRpc(
  store: RoomStore,
  ctx: VisitorCtx,
  request: Extract<ToCloud, { type: 'federation.rpc' }>,
  options: {
    publicOrigin: string;
    online: boolean;
    sceneVersion: string;
    ownerOnline: boolean;
    changed(id: string): void;
  },
) {
  const owner = store.localOwner(),
    body = request.body && typeof request.body === 'object' ? (request.body as Record<string, unknown>) : {};
  const reply = (status: number, body: unknown) => ({ status, body });
  if (request.method === 'GET' && request.path === '/api/room/session')
    return reply(200, {
      member: owner,
      canReadWork: true,
      requested: false,
      publisherOnline: options.online,
      sceneVersion: options.sceneVersion,
      publicOrigin: options.publicOrigin,
    });
  if (request.method === 'GET' && request.path === '/api/room/members')
    return reply(200, {
      members: store
        .members()
        .map((m) => ({
          ...m,
          online:
            m.id === owner.id
              ? options.ownerOnline
              : [...ctx.clients.values()].some((c) => c.accountId === m.id && c.ws.readyState === 1),
          canReadWork: store.canRead(m.id),
          requested: store.requests.has(m.id),
        })),
    });
  if (request.method !== 'POST' && !(request.method === 'DELETE' && request.path === '/api/room/members'))
    return reply(405, { error: 'Method not allowed' });
  try {
    if (request.path === '/api/room/invites') {
      const invite =
        typeof body.memberId === 'string'
          ? store.loginInvite(body.memberId)
          : store.invite(body.role as Exclude<RoomRole, 'owner'>);
      return reply(200, { ...invite, publicOrigin: options.publicOrigin });
    }
    if (request.path === '/api/room/request') return reply(200, { ok: true });
    if (typeof body.memberId !== 'string') return reply(400, { error: 'Member required' });
    if (request.path === '/api/room/grants') {
      if (typeof body.allow !== 'boolean') return reply(400, { error: 'Permission required' });
      if (body.allow && ![...ctx.clients.values()].some((c) => c.accountId === body.memberId && c.ws.readyState === 1))
        return reply(409, { error: 'Member is offline' });
      store.grant(body.memberId, body.allow);
      options.changed(body.memberId);
      return reply(200, { ok: true });
    }
    if (request.path === '/api/room/members') {
      if (request.method === 'DELETE') store.remove(body.memberId);
      else store.role(body.memberId, body.role as Exclude<RoomRole, 'owner'>);
      options.changed(body.memberId);
      return reply(200, { ok: true });
    }
    return reply(404, { error: 'Not found' });
  } catch {
    return reply(400, { error: 'Invalid request' });
  }
}
