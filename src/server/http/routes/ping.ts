// Private assets stay outside the bundle. The visitor server never loads this route.
import { readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { localRequest } from '../../herdr/mode.js';
import { localPingAssets, LOCAL_PING_PATH } from '../../ping/local-assets.js';
import { readBody, send } from '../util.js';
import type { Route } from '../router.js';

const MIME: Record<string, string> = { '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg' };
export const pingAssetsRoute: Route = {
  prefix: '/ping-assets/', auth: 'public',
  async handle(ctx, { req, res, path: p }) {
    if (!localRequest(req, ctx.cfg) && !ctx.auth.fromRequest(req)) return send(res, 403, { error: 'Not allowed' });
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'Method not allowed' }, { allow: 'GET, HEAD' });
    // Check the original spelling too: URL parsing normalizes literal ../ segments.
    let rawPath: string;
    try { rawPath = decodeURIComponent((req.url ?? '').split('?')[0]); }
    catch { return send(res, 404, { error: 'Not found' }); }
    const name = rawPath.slice('/ping-assets/'.length);
    if (rawPath !== p) return send(res, 404, { error: 'Not found' });
    const dir = await localPingAssets(ctx).directory();
    const mime = MIME[path.extname(name).toLowerCase()];
    if (!dir || !mime || !name || name.includes('..') || /[\\/\x00-\x1f]/.test(name) || path.isAbsolute(name)) return send(res, 404, { error: 'Not found' });
    try {
      const root = realpathSync(dir), file = realpathSync(path.join(root, name));
      if (path.dirname(file) !== root || !statSync(file).isFile()) return send(res, 404, { error: 'Not found' });
      const body = readFileSync(file);
      res.writeHead(200, { 'content-type': mime, 'content-length': body.length, 'cache-control': 'private, max-age=3600', 'x-content-type-options': 'nosniff', 'cross-origin-resource-policy': 'same-origin' });
      res.end(req.method === 'HEAD' ? undefined : body);
    } catch { return send(res, 404, { error: 'Not found' }); }
  },
};

/** The opt-in switch is local-only, even for signed-in remote users. No paths are returned. */
export const pingLocalRoute: Route = {
  path: LOCAL_PING_PATH, auth: 'public',
  async handle(ctx, { req, res }) {
    if (!localRequest(req, ctx.cfg)) return send(res, 403, { error: 'Local requests only' });
    const assets = localPingAssets(ctx);
    if (req.method === 'GET') return send(res, 200, await assets.state(), { 'cache-control': 'no-store' });
    if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' }, { allow: 'GET, POST' });
    let enabled: boolean;
    try {
      const body = JSON.parse(await readBody(req, 256));
      if (typeof body?.enabled !== 'boolean') throw new Error('invalid switch');
      enabled = body.enabled;
    } catch { return send(res, 400, { error: 'Expected an enabled boolean' }); }
    send(res, 200, await assets.retry(enabled), { 'cache-control': 'no-store' });
  },
};
