import { BULI_ASLEEP, BULI_CHAT_PATH } from '../../shared/buli-chat.js';
import { BULI_VOICE_PATH } from '../../shared/buli-voice.js';
import { BULI_LIVE_PATH } from '../../shared/buli-live.js';
import { LOCAL_PING_PATH } from '../ping/local-assets.js';
import type { Ctx } from '../office/context.js';
import type { Client } from '../office/client.js';
import type { ClientMsg } from '../../shared/protocol.js';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { isHerdr, localObserver, localObserverPeer } from './mode.js';
import { herdrSource } from '../herdr.js';
import { send } from '../http/util.js';
import { BALATRO_PATH } from '../../shared/bossoffice.js';
import { MAILBOX_PATH } from '../../shared/mailbox.js';
import { ROBOT_PATH } from '../../shared/robot.js';
import { COUNSELOR_PATH } from '../../shared/counselor.js';
import { PHOTO_UPLOAD_PATH } from '../../shared/photo-booth.js';
import { FORWARDS_PATH } from '../tunnel/wire.js';
import { OBSERVER_NOTICE, OBSERVER_NOTICE_EVERY, observerVerdict } from '../../shared/observer.js';
import { throttle } from '../office/client.js';

/** True when the observer handled or refused the message. What shared/observer.ts doesn't allow stays closed. */
export function observerMessage(ctx: Ctx, c: Client, msg: ClientMsg): boolean {
  if (!isHerdr(ctx.cfg)) return false;
  if (msg.t === 'worker.attach') {
    const source = herdrSource(ctx);
    // Only an employee on your floor, or the owl (server/owl), who is on every floor.
    if (msg.workerId !== source.owlId() && !source.workers(ctx.floorOf(c)).some(w => w.id === msg.workerId)) return true;
    const snap = source.snapshot(msg.workerId);
    if (snap) {
      c.attached.add(msg.workerId);
      ctx.sendTo(c, { t: 'term.snapshot', workerId: msg.workerId, ...snap });
    }
    return true;
  }
  if (msg.t === 'worker.detach') { c.attached.delete(msg.workerId); return true; }
  // Also in shared/observer.ts; server/away/ still only listens to the boss's signed-in page.
  if (msg.t === 'away.out' || msg.t === 'away.ride' || msg.t === 'away.back') return false;
  const verdict = observerVerdict(msg.t);
  if (verdict === 'allow') return false;
  // The page shows the notice in the player's language; asked again within seconds, it stays quiet.
  if (verdict === 'refuse' && throttle(c, 'observer.notice', OBSERVER_NOTICE_EVERY)) ctx.sendTo(c, { t: 'toast', text: OBSERVER_NOTICE, level: 'warn' });
  return true;
}

/**
 * The POSTs an observer may make: one starts the Balatro installed on this Mac (server/bossoffice/), which
 * acts on no pane; the other is the letter slot (http/routes/mailbox.ts), which types the boss's letter into
 * the main conversation's pane only, and checks its own way in again. The local signal-material
 * switch writes only its own preference/cache and checks loopback and same origin in its route. The photo booth's
 * hand-in (http/routes/photo-booth.ts) takes one checked PNG from the boss's signed-in page, with the pass the boss's
 * own E was given, into the photo folder under a name the office makes. Buli's voice and its Gemini Live token
 * (http/routes/buli-voice.ts, buli-live.ts) check for the boss's own page again in their routes.
 */
const OBSERVER_POSTS = new Set(['/desktop-login', BULI_CHAT_PATH, BULI_VOICE_PATH, BULI_LIVE_PATH, BALATRO_PATH, MAILBOX_PATH, LOCAL_PING_PATH, PHOTO_UPLOAD_PATH]);

/**
 * The GETs under /api/ an observer may make: the bookshelf's three (server/herdr/bookshelf.ts), which read only
 * the Markdown and pictures in the floor's project folder, the search, which only reads the panes of the floor it is
 * asked about (server/herdr/search.ts), and the list of web servers running in the floors' project folders
 * (server/herdr/services.ts), with each one's port, program name and page title. And whether there is a federated
 * room, which without federation is always no (http/routes/room.ts); with it, federation/http.ts answers first.
 */
const OBSERVER_API_GETS = new Set(['/api/docs', '/api/docs/file', '/api/docs/picture', '/api/search', FORWARDS_PATH, '/api/room/session']);

/** This runs before relay, authentication routes and uploads. */
export function observerRequest(ctx: Ctx, req: IncomingMessage, res: ServerResponse): boolean {
  if (!isHerdr(ctx.cfg)) return false;
  const p = new URL(req.url ?? '/', 'http://localhost').pathname;
  if (!localObserver(req, ctx.cfg)) {
    if (p === BULI_CHAT_PATH && req.method === 'POST') { send(res, 200, BULI_ASLEEP); return true; }
    const mailbox = p === MAILBOX_PATH && req.method === 'POST' && ctx.features?.mailbox && localObserverPeer(req, ctx.cfg);
    send(res, 403, mailbox ? { ok: false, error: 'refused' } : { error: 'Local observer only' });
    return true;
  }
  const allowedPost = req.method === 'POST' && (OBSERVER_POSTS.has(p) || (ctx.features?.robot && (p === ROBOT_PATH.send || p === ROBOT_PATH.say)) || (ctx.features?.counselor && p === COUNSELOR_PATH.say) || ['/api/login', '/api/link', '/api/logout'].includes(p));
  const allowedGet = req.method === 'GET' && (OBSERVER_API_GETS.has(p) || p.startsWith('/api/term/') || p === '/api/login');
  if ((req.method !== 'GET' && !allowedPost) || (p.startsWith('/api/') && p !== '/api/whoami' && p !== '/api/health' && !allowedGet && !allowedPost)) {
    send(res, 403, { error: 'herdr observation is read-only' }); return true;
  }
  return false;
}
