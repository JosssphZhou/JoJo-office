import type { Client } from '../office/client.js';
import type { ClientMsg } from '../../shared/protocol.js';
import type { Ctx } from '../office/context.js';
import { throttle } from '../office/client.js';
import { herdrSource } from '../herdr.js';

const PLAY = new Set(['ping', 'move', 'profile', 'doing', 'floor.go', 'act', 'sit', 'emote', 'chat',
  'toss', 'gong', 'horn', 'dice.roll', 'ball.take', 'ball.throw', 'car.enter', 'car.leave', 'car.drive', 'car.honk',
  // The lobby's bell and guestbook: their handler cleans and checks the note, and only takes them in the lobby.
  'reception.ring', 'reception.sign',
  // The photo booth's E: a countdown for the floor; a visitor is never handed the pass that keeps a picture.
  'photo.shoot']);
const READ = new Set(['worker.attach', 'live.open', 'live.watch', 'live.scroll']);
const CLOSE = new Set(['worker.detach', 'live.close']);
/** LAN-only messages are closed by default, before the normal visitor/observer checks. */
export function lanMessage(ctx: Ctx, c: Client, m: ClientMsg): boolean {
  if (!c.lanVisitor) return false;
  if (m.t === 'chat' && !throttle(c, 'lan.chat', 1000)) return true;
  if (PLAY.has(m.t) || CLOSE.has(m.t)) return false;
  // A card has task/handoff metadata, not just terminal output: never open it on this entrance.
  if (m.t === 'desk.card') return c.terminalsGranted === true;
  if (!READ.has(m.t)) return true;
  // The first-part policy escorts an ungranted visitor, including a forged worker id.
  if (!c.terminalsGranted) return false;
  const source = herdrSource(ctx);
  const allowed = new Set(source.workers(ctx.floorOf(c)).filter(w => !w.mainPane && w.id !== source.owlId()).map(w => w.id));
  if (m.t === 'live.watch') return !Array.isArray(m.workerIds) || !m.workerIds.every(id => typeof id === 'string' && allowed.has(id));
  return !('workerId' in m && allowed.has(m.workerId));
}
