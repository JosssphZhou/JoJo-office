import { issueVisitorToken, visitorRequest } from '../visitor-rules/http.js';
// What the visitor server answers over HTTP: the client bundle, the office page with the visitor flag
// set, and a few small read-only answers made from the demo (the boards, a staff card's two files, the
// meeting room's reviews). Only GET. There is no sign-in, no upload,
// no file of this machine outside the bundle, and none of the office's own routes (http/routes/*)
// are loaded: a path that isn't below gets a 404.
import { readFileSync } from 'node:fs';
import type http from 'node:http';
import path from 'node:path';
import { isBotKind } from '../../shared/boardbots.js';
import { NO_FEATURES, withFeatures, type OfficeFeatures } from '../../shared/features.js';
import { withVisitor } from '../../shared/visitor.js';
import { publicFile, serveFile } from '../http/static.js';
import { send } from '../http/util.js';
import type { VisitorCtx } from './context.js';
import { botBoard, linearBoard, roomDoc, staffDoc } from './demo/boards.js';
import { langOf } from './lang.js';
import { demoBoards } from './demo/workboards.js';
import { WORK_BOARDS_PATH } from '../../shared/workboards.js';

/** The bundle's pages for signing in, invitations and the 2D view: the visitor office has none of them. */
const OTHER_PAGES = /^\/(login|lite|claim|join)(\.html(\.(br|gz))?)?$/;

const NO_STORE = { 'cache-control': 'no-store' };

/**
 * Every part of the office that belongs to one person's setup is off (the boss's office and its card
 * table, the machine room, the projector), whatever this machine's environment says. The meeting
 * room's reviews are on: here they are the demo's (demo/reviews.ts), not anybody's task folders. So are the
 * work boards (demo/workboards.ts).
 */
const VISITOR_FEATURES: OfficeFeatures = { ...NO_FEATURES, meetingRoom: true, workBoards: true };

/** The office page: the bundle's index.html, told that this is the visitor office and that every personal part is off. */
function officePage(ctx: VisitorCtx, res: http.ServerResponse) {
  let html: string;
  try {
    html = readFileSync(path.join(ctx.publicDir, 'index.html'), 'utf8');
  } catch {
    return send(res, 404, { error: 'Not found' });
  }
  const body = Buffer.from(withVisitor(withFeatures(html, VISITOR_FEATURES)));
  res
    .writeHead(200, {
      'content-type': 'text/html; charset=utf-8',
      'content-length': String(body.length),
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY',
      'referrer-policy': 'no-referrer',
    })
    .end(body);
}

export function requestHandler(ctx: VisitorCtx) {
  return (req: http.IncomingMessage, res: http.ServerResponse) => {
    try {
      issueVisitorToken(req, res);
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'The visitor office is read-only' }, { allow: 'GET, HEAD' });
      if (visitorRequest(ctx, req, res)) return;
      let url: URL;
      let p: string;
      try {
        url = new URL(req.url ?? '/', 'http://x');
        p = decodeURIComponent(url.pathname);
      } catch {
        return send(res, 400, { error: 'Bad request' });
      }
      const q = url.searchParams;
      if (p === '/api/health') return send(res, 200, { ok: true, visitor: true });
      // The page asks who it is signed in as before it comes in: a visitor, and never an admin.
      if (p === '/api/whoami') return send(res, 200, { ok: true, me: { admin: false } });
      if (p === '/' || p === '/index.html') return officePage(ctx, res);
      if (OTHER_PAGES.test(p)) return void res.writeHead(302, { location: '/' }).end();

      if (p === '/boardbots') {
        const kind = q.get('kind');
        if (!isBotKind(kind)) return send(res, 400, { error: 'No such robot' });
        const board = botBoard(ctx.director, q.get('floor') ?? '', kind, langOf(req), Date.now());
        return board ? send(res, 200, board, NO_STORE) : send(res, 404, { error: 'No such floor' });
      }
      if (p === WORK_BOARDS_PATH) {
        const boards = demoBoards(ctx.director, q.get('floor') ?? '', langOf(req), Date.now());
        return boards ? send(res, 200, boards, NO_STORE) : send(res, 404, { error: 'No such floor' });
      }
      if (p === '/linear/board') {
        const board = linearBoard(ctx.director, q.get('floor') ?? '', langOf(req), Date.now());
        return board ? send(res, 200, board, NO_STORE) : send(res, 404, { error: 'No such floor' });
      }
      if (p === '/staff/doc') {
        const which = q.get('k');
        const reply = which === 'task' || which === 'handoff' ? staffDoc(ctx.director, (q.get('w') ?? '').slice(0, 64), (q.get('t') ?? '').slice(0, 64), which, langOf(req)) : ({ error: 'stale' } as const);
        return send(res, 'error' in reply ? { missing: 404, unavailable: 403, stale: 409 }[reply.error] : 200, reply, NO_STORE);
      }
      // The meeting room: the demo's reviews, and the text of one of their files by its token.
      if (p === '/meetings/room') return send(res, 200, ctx.director.room(langOf(req), (q.get('v') ?? '').slice(0, 64)), NO_STORE);
      if (p === '/meetings/doc') {
        const reply = roomDoc(ctx.director, (q.get('t') ?? '').slice(0, 64), langOf(req));
        return send(res, 'error' in reply ? { missing: 404, unavailable: 403, stale: 409 }[reply.error] : 200, reply, NO_STORE);
      }
      if (p.startsWith('/api/')) return send(res, 404, { error: 'Not found' });

      // The rest of the client bundle, and nothing outside it (see publicFile).
      const file = publicFile(ctx.publicDir, p);
      if (file) return serveFile(res, file, p.startsWith('/assets/'), req.headers['accept-encoding']);
      res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
    } catch (err) {
      console.error('agent-office visitor:', (err as Error).message);
      if (!res.headersSent) send(res, 500, { error: 'Internal error' });
    }
  };
}
