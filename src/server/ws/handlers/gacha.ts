// The lobby's capsule machine (shared/gacha.ts): E there draws with the jar's coins, for the boss alone, and
// everyone in the lobby sees the crank turn and the capsule drop. Friends and visitors see the jar and the
// machine and can't draw; LAN visitors' and the visitor office's lists of messages don't have the draw at all.
// The dressing room only takes the prizes that have been won (see wonLook), from anyone.
import { sanitizeLook } from '../../../shared/avatar.js';
import { DRAW_MS, GACHA_FLOOR, wonLook } from '../../../shared/gacha.js';
import type { GachaClientMsg } from '../../../shared/protocol.js';
import { gachaOf } from '../../gacha.js';
import { isHerdr } from '../../herdr/mode.js';
import { throttle } from '../../office/client.js';
import type { Ctx } from '../../office/context.js';
import { boss } from './guard-greeting.js';
import { presenceHandlers } from './presence.js';
import type { FeatureHooks, HandlerMap, ViewPieces } from './types.js';

/** Until when each office's machine is still turning (ms since the epoch): one draw at a time. */
const turning = new WeakMap<Ctx, number>();
/** The least time between two presses from one page that are answered (ms). */
export const PRESS_EVERY_MS = 800;

export const gachaHandlers = {
  'gacha.draw'(ctx, c) {
    const lobby = ctx.floorOf(c);
    if (lobby?.id !== GACHA_FLOOR || !isHerdr(ctx.cfg) || !throttle(c, 'gacha.draw', PRESS_EVERY_MS)) return;
    // The coins and the prizes are the office's: the boss's, the same one the guard steps aside for.
    if (!boss(ctx, c)) return ctx.warn(c, 'Boss only');
    if ((turning.get(ctx) ?? 0) > Date.now()) return;
    const bank = gachaOf(ctx);
    const got = bank.draw();
    if ('error' in got) {
      if (got.error === 'empty') return ctx.warn(c, 'All collected');
      return ctx.sendTo(c, { t: 'toast', text: '{0} more coins to draw', args: [String(got.short)], level: 'warn' });
    }
    turning.set(ctx, Date.now() + DRAW_MS);
    ctx.toFloor(lobby, { t: 'gacha.drawn', by: c.peer.name, prize: got.prize, rarity: got.rarity });
    ctx.broadcast({ t: 'gacha.coins', ...bank.view() });
  },
} satisfies HandlerMap<GachaClientMsg>;

/** The jar and the prizes won, for whoever walks into the lobby, where the dressing room is too. */
export const gachaView: ViewPieces['gacha'] = (ctx, floor) => (floor?.id === GACHA_FLOOR && isHerdr(ctx.cfg) ? gachaOf(ctx).view() : undefined);

/** Tells a page that has just come in whether it's the boss's, which alone may draw. */
export const gachaHooks: FeatureHooks = {
  arrived(ctx, c) {
    if (isHerdr(ctx.cfg)) ctx.sendTo(c, { t: 'gacha.you', draw: boss(ctx, c) });
  },
};

/**
 * Someone's name, color and look (presence.ts), with any prize the machine hasn't given kept off: what they had
 * on in its place stays. What they have on already stays on, won or not, as it came with them from their last
 * visit. Only in the herdr office, the one with the machine.
 */
export const gachaProfile: typeof presenceHandlers.profile = (ctx, c, msg) => {
  if (!isHerdr(ctx.cfg)) return presenceHandlers.profile(ctx, c, msg);
  const was = c.peer.look;
  presenceHandlers.profile(ctx, c, { ...msg, look: wonLook(sanitizeLook(msg.look, was), was, gachaOf(ctx).wonSet) });
};
