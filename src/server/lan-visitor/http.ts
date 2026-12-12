import { BULI_ASLEEP, BULI_CHAT_PATH } from '../../shared/buli-chat.js';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { NO_FEATURES, withFeatures } from '../../shared/features.js';
import type { Ctx } from '../office/context.js';
import { publicFile, serveFile } from '../http/static.js';
import { send } from '../http/util.js';
import { visitorRequest, terminalPath } from '../visitor-rules/http.js';
import { photoIdOf } from '../../shared/photo-booth.js';
import { servePhoto } from '../http/routes/photo-booth.js';

// Only the built page, its executable bundle, selected scene models/fonts and our own signals.
// No generic bundle fallback, HTML copies, compressed bypasses, maps, original signals or private files.
export function lanAsset(p: string): boolean {
  if (p === '/favicon.svg') return true;
  if (/^\/fonts\/fredoka-[a-z-]+\.woff2$/.test(p)) return true;
  if (/^\/signals\/custom\/[a-zA-Z0-9_-]+\.(png|webp|svg)$/.test(p)) return true;
  if (/(original|doraemon|balatro|timelapse|projector|recording)/i.test(p)) return false;
  if (/^\/assets\/[a-zA-Z0-9_.-]+\.(js|css|woff2)$/.test(p)) return true;
  // The pictures on the lobby's showcase wall, screenshots chosen to show anyone (client/features/showcase-wall/images/SOURCES.md).
  if (/^\/assets\/showcase-(cat|courier|office|dog)-[a-zA-Z0-9_-]+\.webp$/.test(p)) return true;
  // wear-*: what the wardrobe puts on people, which a visitor sees on whoever wears it (client/world/character/wear-models.ts).
  // bookcaseClosedDoors, coatRackStanding: the lobby dressing room's wardrobes and coat rack (client/features/wardrobe).
  // desk: the lobby's reception desk (client/features/reception).
  // tableRound, chair: the lobby's dice table and its chairs (client/features/dice/assets.ts).
  // honor-trophy: the trophies on the lobby's honor wall (client/features/honor-wall/assets.ts).
  // gacha-coin: the coins in the lobby's jar by the capsule machine (client/features/gacha/assets.ts).
  // chairDesk, computerScreen, computerKeyboard: the manager's chair, screen and keyboard at a long table's head (client/world/office/head-furniture.ts).
  return /^\/assets\/(guard-generic|dog-[a-z_]+|cat-(?:maine|toastie)|lampRoundTable|lampRoundFloor|sideTable|lounge|desk_props|books|toaster|plantSmall[123]|bookcaseOpenLow|bookcaseClosedDoors|coatRackStanding|plants|kitchenBlender|pottedPlant|rugRound|king-regalia|kitchen|desk|wear-[a-z0-9-]+|tableRound|chair|honor-trophy|gacha-coin|chairDesk|computerScreen|computerKeyboard)-[a-zA-Z0-9_-]+\.glb$/.test(p);
}
/** This listener has no office route table, authentication, relay or private-file handlers. */
export function lanRequest(ctx: Ctx) {
  return (req: IncomingMessage, res: ServerResponse) => {
    res.setHeader('cache-control', 'no-store');
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('x-frame-options', 'DENY');
    res.setHeader('referrer-policy', 'no-referrer');
    let p: string;
    try { p = decodeURIComponent(new URL(req.url ?? '/', 'http://lan').pathname); }
    catch { return send(res, 400, { error: 'Bad request' }); }
    if (p === BULI_CHAT_PATH && req.method === 'POST') return send(res, 200, BULI_ASLEEP);
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 403, { error: 'Visitor entrance only' });
    if (p === '/api/health') return send(res, 200, { ok: true, visitor: true });
    if (p === '/api/whoami') return send(res, 200, { ok: true, me: { admin: false, visitor: true, canGrantTerminals: false } });
    // Keep terminal attempts visible to security; every private HTTP route stays closed even after a grant.
    if (terminalPath(p)) {
      const lanCtx = { ...ctx, clients: new Map([...ctx.clients].filter(([, c]) => c.lanVisitor)) };
      visitorRequest(lanCtx, req, res);
      if (res.writableEnded) return;
      return send(res, 403, { error: 'Private files are not available to visitors' });
    }
    if (p === '/' || p === '/index.html') {
      try {
        const html = withFeatures(readFileSync(path.join(ctx.publicDir, 'index.html'), 'utf8'), NO_FEATURES);
        return void res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(req.method === 'HEAD' ? '' : html);
      } catch { return send(res, 404, { error: 'Not found' }); }
    }
    // The photo booth's wall: the address of a photo, which is served while it's one of the six on the wall, and
    // nothing else in the photo folder; any other path under it is turned away with the rest below.
    if (photoIdOf(p)) return servePhoto(ctx, req, res, p);
    if (lanAsset(p)) {
      const file = publicFile(ctx.publicDir, p);
      try {
        if (file && realpathSync(file).startsWith(realpathSync(ctx.publicDir) + path.sep)) return serveFile(res, file, true);
      } catch { /* A broken or escaping symlink is not a public asset. */ }
      return send(res, 404, { error: 'Not found' });
    }
    return send(res, 403, { error: 'Visitor entrance only' });
  };
}
