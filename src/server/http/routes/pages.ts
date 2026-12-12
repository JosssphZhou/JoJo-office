// The office's pages and the rest of the client bundle.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { localPingAssets } from '../../ping/local-assets.js';
import { withFeatures } from '../../../shared/features.js';
import { publicFile, serveFile } from '../static.js';
import { send } from '../util.js';
import type { Route, RouteRequest } from '../router.js';
import type { Ctx } from '../../office/context.js';

/** One of the bundle's own pages, never cached, so a new version is picked up at once. */
const page = (name: string) => (ctx: Ctx, { req, res }: RouteRequest) => serveFile(res, path.join(ctx.publicDir, name), false, req.headers['accept-encoding']);

/**
 * The office page itself: the bundle's index.html with which personal parts are on (see
 * shared/features.ts) set in its head, so the page knows before it builds the office. Never cached.
 */
async function officePage(ctx: Ctx, { res }: RouteRequest) {
  let html: string;
  try {
    html = readFileSync(path.join(ctx.publicDir, 'index.html'), 'utf8');
  } catch {
    return send(res, 404, { error: 'Not found' });
  }
  const body = Buffer.from(withFeatures(html, { ...ctx.features, pingAssets: !!(await localPingAssets(ctx).directory()) }));
  res.writeHead(200, {
    'content-type': 'text/html; charset=utf-8',
    'content-length': String(body.length),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'referrer-policy': 'no-referrer',
  }).end(body);
}

export const pageRoutes = {
  health: { path: '/api/health', auth: 'public', handle: (_ctx, { res }) => send(res, 200, { ok: true }) },
  assets: {
    prefix: '/assets/',
    auth: 'public',
    handle(ctx, { req, res, path: p }) {
      const file = publicFile(ctx.publicDir, p);
      if (file) return serveFile(res, file, true, req.headers['accept-encoding']);
      res.writeHead(404).end();
    },
  },
  login: { path: ['/login', '/login.html'], auth: 'public', handle: page('login.html') },
  claim: { path: ['/claim', '/claim.html'], auth: 'public', handle: page('claim.html') },
  join: { path: ['/join', '/join.html'], auth: 'public', handle: page('join.html') },
  favicon: { path: '/favicon.svg', auth: 'public', handle: page('favicon.svg') },
  office: { path: ['/', '/index.html'], auth: 'session', handle: officePage },
  // The 2D view: the workers, their terminals and the boards, without the 3D office (lite.ts).
  lite: { path: ['/lite', '/lite.html'], auth: 'session', handle: page('lite.html') },
  /** Anything else in the bundle; last, since it answers every path. */
  bundle: {
    prefix: '/',
    auth: 'session',
    handle(ctx, { req, res, path: p }) {
      const file = publicFile(ctx.publicDir, p);
      if (file) return serveFile(res, file, false, req.headers['accept-encoding']);
      res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
    },
  },
} satisfies Record<string, Route>;
