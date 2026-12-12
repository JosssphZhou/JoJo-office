// The lobby's photo booth (shared/photo-booth.ts): E in it counts down and flashes for everyone on the floor, visitors
// too. Only the boss's E also hands their page a one-time pass to send the picture in (http/routes/photo-booth.ts).
import { PHOTO_BOOTH, PHOTO_BUSY_MS, PHOTO_COUNT_MS, PHOTO_EVERY_MS, PHOTO_FLOOR, PHOTO_REACH } from '../../../shared/photo-booth.js';
import type { PhotoBoothClientMsg } from '../../../shared/protocol.js';
import { throttle } from '../../office/client.js';
import { albumOf, issuePass, photoOwner } from '../../photo-booth.js';
import type { HandlerMap, ViewPieces } from './types.js';

/** When each floor's last countdown started: one picture at a time. */
const started = new WeakMap<object, number>();

export const photoBoothHandlers = {
  'photo.shoot'(ctx, c) {
    const floor = ctx.floorOf(c);
    if (floor?.id !== PHOTO_FLOOR) return;
    // Only from in or by the booth, wherever the page says E was pressed.
    if (Math.hypot(c.peer.x - PHOTO_BOOTH.x, c.peer.z - PHOTO_BOOTH.z) > PHOTO_REACH) return;
    const now = Date.now();
    if ((started.get(floor) ?? -Infinity) + PHOTO_BUSY_MS > now || !throttle(c, 'photo.shoot', PHOTO_EVERY_MS, now)) return;
    started.set(floor, now);
    ctx.toFloor(floor, { t: 'photo.countdown', by: c.peer.name, ms: PHOTO_COUNT_MS });
    if (photoOwner(ctx, c)) ctx.sendTo(c, { t: 'photo.take', shot: issuePass(ctx, c, floor.id, now + PHOTO_COUNT_MS) });
  },
} satisfies HandlerMap<PhotoBoothClientMsg>;

/** The wall's photos, for whoever walks into the lobby. */
export const photosView: ViewPieces['photos'] = (ctx, floor) => (floor?.id === PHOTO_FLOOR ? albumOf(ctx).latest() : undefined);
