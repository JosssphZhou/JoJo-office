import { bossReports } from '../../boss-queue/index.js';
import type { BossQueueClientMsg } from '../../../shared/boss-queue.js';
import type { FeatureHooks, HandlerMap } from './types.js';

export const bossQueueHandlers = {
  'boss.decision.open'(ctx, c, msg) { void bossReports(ctx)?.open(c, msg.id); },
} satisfies HandlerMap<BossQueueClientMsg>;

export const bossQueueHooks: FeatureHooks = { arrived: (ctx, c) => bossReports(ctx)?.arrived(c) };
