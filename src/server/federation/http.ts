import type http from 'node:http';
import type { Ctx } from '../office/context.js';
import { localRequest, localObserver } from '../herdr/mode.js';
import { RPC_PATHS, type RpcPath } from '../../shared/federation/protocol.js';
import { send } from '../http/util.js';
interface Host {
  online: boolean;
  publicOrigin: string;
  ownerName(): string;
  bindingRequired(): boolean;
  bind(id: string): boolean;
  rpc(path: RpcPath, method: 'GET' | 'POST' | 'DELETE', body?: unknown): Promise<{ status: number; body: unknown }>;
}
export function federationHttp(ctx: Ctx, host: Host) {
  return (req: http.IncomingMessage, res: http.ServerResponse): boolean => {
    let url: URL;
    try {
      url = new URL(req.url ?? '/', 'http://local');
    } catch {
      return false;
    }
    if (!url.pathname.startsWith('/api/room/')) return false;
    res.setHeader('cache-control', 'no-store');
    const auth = ctx.auth.fromRequest(req);
    const owner = auth?.account ? auth.account.role === 'admin' : localObserver(req, ctx.cfg);
    if (!localRequest(req, ctx.cfg) || !owner) {
      send(res, 403, { error: 'Forbidden' });
      return true;
    }
    const p = url.pathname as RpcPath;
    if (
      url.pathname === '/api/room/bind' &&
      req.method === 'POST' &&
      req.headers.origin === `${ctx.cfg.tls ? 'https' : 'http'}://${req.headers.host}`
    ) {
      void (async () => {
        let body = '';
        for await (const chunk of req) {
          body += chunk;
          if (body.length > 1024) throw Error('Large');
        }
        const id = JSON.parse(body).peerId;
        if (typeof id !== 'string' || !host.bind(id)) {
          send(res, 403, { error: 'Owner connection required' });
          return;
        }
        send(res, 200, { ok: true });
      })().catch(() => send(res, 400, { error: 'Invalid request' }));
      return true;
    }
    if (!(RPC_PATHS as readonly string[]).includes(p) || !['GET', 'POST', 'DELETE'].includes(req.method ?? '')) {
      send(res, 404, { error: 'Not found' });
      return true;
    }
    if (req.method !== 'GET' && req.headers.origin !== `${ctx.cfg.tls ? 'https' : 'http'}://${req.headers.host}`) {
      send(res, 403, { error: 'Origin rejected' });
      return true;
    }
    if (p === '/api/room/session' && req.method === 'GET' && (!host.online || host.bindingRequired())) {
      send(res, 200, {
        bridge: true,
        bindingRequired: host.bindingRequired(),
        member: { id: 'local-owner', name: host.ownerName(), role: 'owner' },
        canReadWork: true,
        requested: false,
        publisherOnline: false,
        publicOrigin: host.publicOrigin,
      });
      return true;
    }
    void (async () => {
      let body: unknown;
      if (req.method !== 'GET') {
        if (!req.headers['content-type']?.startsWith('application/json')) throw Error('JSON required');
        const chunks: Buffer[] = [];
        let n = 0;
        for await (const b of req) {
          n += b.length;
          if (n > 4096) throw Error('Too large');
          chunks.push(b);
        }
        body = JSON.parse(Buffer.concat(chunks).toString());
      }
      const reply = await host.rpc(p, req.method as 'GET' | 'POST' | 'DELETE', body);
      const data =
        reply.body && typeof reply.body === 'object'
          ? { ...reply.body, bridge: true, bindingRequired: host.bindingRequired(), publicOrigin: host.publicOrigin }
          : reply.body;
      send(res, reply.status, data);
    })().catch(() => {
      if (!res.headersSent) send(res, 503, { error: 'Room unavailable', bridge: true });
    });
    return true;
  };
}
