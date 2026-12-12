import type { ClientMsg } from '../../../shared/protocol.js';
import { BOSS_HERDR } from '../../../shared/protocol/boss-herdr.js';
import { bossHerdr } from '../../boss-herdr/index.js';
import type { Ctx } from '../../office/context.js';
import type { Client } from '../../office/client.js';
import type { FeatureHooks } from './types.js';
/** Overlay the existing terminal channel only for the named boss target. */
export function bossHerdrMessage(ctx: Ctx, c: Client, msg: ClientMsg): boolean {
  const id = 'workerId' in msg ? msg.workerId : undefined;
  if (msg.t === 'live.close') { bossHerdr(ctx)?.close(c); return false; }
  if (id !== BOSS_HERDR) return false;
  const source = bossHerdr(ctx);
  if (!source) return true;
  switch (msg.t) {
    case 'live.open': source.open(c); break;
    case 'live.input': source.input(c, msg.data, msg.keys); break;
    case 'live.scroll': source.scroll(c, msg.lines, msg.bottom); break;
    case 'live.visible': if (typeof msg.visible === 'boolean') source.show(c, msg.visible); break;
    case 'live.resize': source.resize(c, msg.cols, msg.rows); break;
    case 'live.image': source.image(c, msg); break;
  }
  return true;
}
export const bossHerdrHooks: FeatureHooks = { leaving: (ctx, c) => bossHerdr(ctx)?.close(c), closed: (ctx, c) => bossHerdr(ctx)?.close(c) };
