// The lobby's photo booth over HTTP (shared/photo-booth.ts, server/photo-booth.ts): the boss's page hands in the
// picture it took, and every page gets the wall's photos, one at a time, by id. Neither is under /api/'s read-only
// GETs; the hand-in is one of the herdr observer's POSTs (herdr/policy.ts), and checks its own way in again here.
import type http from 'node:http';
import path from 'node:path';
import { PHOTO_MAX_BYTES, PHOTO_PREFIX, PHOTO_UPLOAD_PATH, photoIdOf } from '../../../shared/photo-booth.js';
import type { Ctx } from '../../office/context.js';
import { albumOf, checkPass, pngProblem } from '../../photo-booth.js';
import type { Route, RouteRequest } from '../router.js';
import { readBytes, sameOrigin, send } from '../util.js';

/**
 * The picture the boss's E took: a PNG in the body and nothing else, from the office's own page, signed in as the
 * owner the pass was given to, while the pass is good. The office checks it is a whole PNG of a size it keeps, names
 * the file itself and keeps it in the photo folder; then the lobby's wall shows it.
 */
async function handIn(ctx: Ctx, { req, res, url }: RouteRequest) {
  // The office's own signed session: in the herdr observer every page on this computer gets in, signed or not.
  const signed = ctx.auth.fromRequest(req);
  if (!signed || !sameOrigin(req, ctx.cfg)) return send(res, 403, { error: 'Only the office’s owner keeps photos' });
  // The office names the file: a query or a file name of the request's own is turned away, not looked at.
  if (url.search || req.headers['content-disposition'] !== undefined) return send(res, 400, { error: 'The office names photos itself' });
  if (req.headers['content-type'] !== 'image/png') return send(res, 415, { error: 'Only a PNG' });
  const length = Number(req.headers['content-length']);
  if (req.headers['content-length'] === undefined || !Number.isSafeInteger(length) || length < 0) return send(res, 411, { error: 'Say how long it is' });
  if (length > PHOTO_MAX_BYTES) return send(res, 413, { error: 'Too large' }, { connection: 'close' });
  const who = { accountId: signed.account?.id, desktopName: signed.desktopName };
  const pass = req.headers['x-photo-shot'];
  if (!checkPass(ctx, pass, who, false)) return send(res, 403, { error: 'No picture is being taken for you' });
  let png: Buffer;
  try {
    png = await readBytes(req, PHOTO_MAX_BYTES);
  } catch {
    return send(res, 413, { error: 'Too large' }, { connection: 'close' });
  }
  const problem = pngProblem(png);
  if (problem) return send(res, 415, { error: 'Not a photo', problem });
  // Spent here, with nothing awaited since it was checked: one picture per pass.
  const floorId = checkPass(ctx, pass, who, true);
  if (!floorId) return send(res, 403, { error: 'No picture is being taken for you' });
  const album = albumOf(ctx);
  const kept = album.save(png);
  if ('error' in kept) return send(res, 500, { error: 'The photo could not be kept' });
  const floor = ctx.floors.get(floorId);
  if (floor) ctx.toFloor(floor, { t: 'photo.wall', photos: album.latest() });
  // Where it went, for the boss's page to say: the folder's name and the file's (「3D 办公室合照/合照-2026-10-06-143205.png」).
  send(res, 200, { ok: true, photo: kept, saved: path.join(path.basename(album.dir), `合照-${kept.id}.png`) });
}

/** The photo at `where` (PHOTO_PREFIX, its id, `.png`) while it is on the wall; a 404 for anything else. The LAN visitors' door uses this too. */
export function servePhoto(ctx: Ctx, req: http.IncomingMessage, res: http.ServerResponse, where: string) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'Method not allowed' }, { allow: 'GET, HEAD' });
  const id = photoIdOf(where);
  const png = id ? albumOf(ctx).read(id) : undefined;
  if (!png) return send(res, 404, { error: 'Not found' });
  res.writeHead(200, {
    'content-type': 'image/png',
    'content-length': String(png.length),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'cross-origin-resource-policy': 'same-origin',
  });
  res.end(req.method === 'HEAD' ? undefined : png);
}

export const photoBoothRoutes = {
  handIn: { method: 'POST', path: PHOTO_UPLOAD_PATH, auth: 'session', handle: handIn },
  photo: { prefix: PHOTO_PREFIX, auth: 'session', handle: (ctx, { req, res, path: where }) => servePhoto(ctx, req, res, where) },
} satisfies Record<string, Route>;
