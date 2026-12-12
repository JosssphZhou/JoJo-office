import { awaySource } from '../../away/index.js';
import type { AwayClientMsg } from '../../../shared/protocol/away.js';
import type { Ctx } from '../../office/context.js';
import type { Client } from '../../office/client.js';
import { presenceHandlers } from './presence.js';
import type { HandlerMap } from './types.js';

function boss(ctx: Ctx, c: Client) {
  const away = awaySource(ctx);
  if (!away || c.out || !c.authenticated?.()) return;
  const name = c.accountId ? ctx.accounts.get(c.accountId)?.name : c.peer.name;
  return name === away.name ? away : undefined;
}
export const awayHandlers = {
  'away.out'(ctx, c, msg) {
    if (msg.pick === 'ride') boss(ctx, c)?.change('ride', 180);
    else if (msg.pick === 'hour' || msg.pick === 'halfday') boss(ctx, c)?.change('out', msg.pick === 'hour' ? 60 : 240);
  },
  'away.ride'(ctx, c) { boss(ctx, c)?.change('ride', 180); },
  'away.back'(ctx, c) { boss(ctx, c)?.change('here', null); },
} satisfies HandlerMap<AwayClientMsg>;

/** Compose the existing action instead of adding away imports to the visitor's presence handler. */
export const awayAct: typeof presenceHandlers.act = (ctx, c, msg) => {
  // Anyone may smoke; only the boss's smoke is also a step away from the computer.
  if (msg.smoke === true && msg.drink === undefined) boss(ctx, c)?.change('smoke', 10);
  // And the cigarette put out (stubbed, taken inside, walked off with) ends the smoke: back, with no wait on away.back's gap.
  if (msg.smoke === false && msg.drink === undefined) {
    const away = boss(ctx, c);
    if (away?.status().state === 'smoke') away.change('here', null);
  }
  presenceHandlers.act(ctx, c, msg);
};
export const awayView = (ctx: Ctx) => awaySource(ctx)?.view();
