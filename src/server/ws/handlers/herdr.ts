// The staff card's messages (see herdr/desk.ts): its details, bringing the employee's pane to the
// front in herdr, and the boss's reply typed into it. Only for an employee on the floor you're on.
import type { HerdrClientMsg } from '../../../shared/protocol.js';
import { herdrSource } from '../../herdr.js';
import { str } from '../../office/input.js';
import type { Client } from '../../office/client.js';
import type { Ctx } from '../../office/context.js';
import { MAX_REPLY } from '../../herdr/desk.js';
import type { HandlerMap, ViewPieces } from './types.js';

/** The worker `id` if he's on the floor `c` is on, or he's the owl (server/owl), who is on every floor. */
function onMyFloor(ctx: Ctx, c: Client, id: unknown): string | undefined {
  const workerId = str(id, 64);
  if (workerId && workerId === herdrSource(ctx).owlId()) return workerId;
  return workerId && herdrSource(ctx).workers(ctx.floorOf(c)).some((w) => w.id === workerId) ? workerId : undefined;
}

/** The owl and its errand, for whoever arrives on a floor. */
export const owlView: ViewPieces['owl'] = (ctx) => herdrSource(ctx).owl();

export const herdrHandlers = {
  'desk.card'(ctx, c, msg) {
    const workerId = onMyFloor(ctx, c, msg.workerId);
    if (!workerId) return;
    void herdrSource(ctx)
      .card(workerId)
      .then((card) => card && ctx.sendTo(c, { t: 'desk.card', ...card }));
  },
  'desk.jump'(ctx, c, msg) {
    const workerId = onMyFloor(ctx, c, msg.workerId);
    if (!workerId) return;
    void herdrSource(ctx)
      .jump(workerId)
      .then((r) => ctx.sendTo(c, { t: 'desk.result', what: 'jump', workerId, ...r }));
  },
  'desk.reply'(ctx, c, msg) {
    const workerId = onMyFloor(ctx, c, msg.workerId);
    if (!workerId) return;
    void herdrSource(ctx)
      .reply(workerId, str(msg.text, MAX_REPLY * 2))
      .then((r) => ctx.sendTo(c, { t: 'desk.result', what: 'reply', workerId, ...r }));
  },
} satisfies HandlerMap<HerdrClientMsg>;
