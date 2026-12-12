// The boss's office computer: one POST that starts the Balatro installed on this Mac (see server/bossoffice/).
// Not under /api/, which the herdr observer shuts (see herdr/policy.ts, which lets exactly this path through).
import type http from 'node:http';
import { createReadStream } from 'node:fs';
import { BALATRO_PATH, BALATRO_WEB } from '../../../shared/bossoffice.js';
import { launchBalatro, type Launcher } from '../../bossoffice/balatro.js';
import { balatroWebFile, balatroWebReady } from '../../bossoffice/web.js';
import { send } from '../util.js';
import type { Route } from '../router.js';

/** Whether the request came from this machine's own network interface, from a page of this office (or from no page at all, like curl). */
export function fromThisMachine(req: http.IncomingMessage): boolean {
  const remote = req.socket.remoteAddress;
  if (remote !== '127.0.0.1' && remote !== '::1' && remote !== '::ffff:127.0.0.1') return false;
  const origin = req.headers.origin;
  if (origin && origin !== `http://${req.headers.host}` && origin !== `https://${req.headers.host}`) return false;
  return req.headers['sec-fetch-site'] !== 'cross-site';
}

const STATUS = { missing: 404, unsupported: 501, failed: 502 } as const;

export function bossOfficeRoute(launch: Launcher = launchBalatro): Route {
  return {
    method: 'POST',
    path: BALATRO_PATH,
    auth: 'session',
    async handle(_ctx, { req, res }) {
      if (!fromThisMachine(req)) return send(res, 403, { ok: false, error: 'failed' });
      const reply = await launch();
      send(res, reply.ok ? 200 : STATUS[reply.error ?? 'failed'], reply);
    },
  };
}

export const bossOfficeRoutes = {
  balatro: bossOfficeRoute(),
  /** Whether the browser build of the game has been made here. */
  webStatus: {
    method: 'GET',
    path: BALATRO_WEB.status,
    auth: 'session',
    handle: (_ctx, { req, res }) => (fromThisMachine(req) ? send(res, 200, { ready: balatroWebReady() }) : send(res, 403, { ready: false })),
  },
  /** The browser build's files, to this machine only: they are made from the game installed here and stay out of the repository. */
  web: {
    method: 'GET',
    prefix: BALATRO_WEB.prefix,
    auth: 'session',
    handle(_ctx, { req, res, path: p }) {
      if (!fromThisMachine(req)) return send(res, 403, { error: 'This machine only' });
      const f = balatroWebFile(p.slice(BALATRO_WEB.prefix.length));
      if (!f) return send(res, 404, { error: 'Not built here' });
      res.writeHead(200, {
        'content-type': f.type,
        'content-length': String(f.size),
        'cache-control': 'private, max-age=600',
        'x-content-type-options': 'nosniff',
        // The page opens it in a frame of its own, and nothing else may.
        'x-frame-options': 'SAMEORIGIN',
        'referrer-policy': 'no-referrer',
      });
      createReadStream(f.file).pipe(res);
    },
  },
} satisfies Record<string, Route>;
