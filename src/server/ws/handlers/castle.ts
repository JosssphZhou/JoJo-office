// The castle under the building (server/herdr/castle.ts): ticking off one of today's three things, and
// reading a decision waiting in line. Each checks for itself that it comes from someone in the castle.
import { CASTLE_FLOOR, type CastleClientMsg } from '../../../shared/castle.js';
import { herdrSource } from '../../herdr.js';
import type { HandlerMap, ViewPieces } from './types.js';

export const castleHandlers = {
  'castle.today.toggle'(ctx, c, msg) {
    void herdrSource(ctx).castle()?.toggleToday(c, msg.index);
  },
  'castle.decision.resolve'(ctx, c, msg) {
    void herdrSource(ctx).castle()?.resolveDecision(c, msg.id, msg.text, msg.choice);
  },
  'castle.decision.open'(ctx, c, msg) {
    void herdrSource(ctx).castle()?.decision(c, msg.id);
  },
} satisfies HandlerMap<CastleClientMsg>;

/** The castle's tables, board and line, for whoever arrives there (only ever the boss: see floor.go). */
export const castleView: ViewPieces['castle'] = (ctx, floor) => (floor?.id === CASTLE_FLOOR ? herdrSource(ctx).castle()?.state() : undefined);

/** The boss's three things for today, on every floor (a castle's board of the day shows them; visitor-rules/policy.ts keeps them from visitors). */
export const todayView: ViewPieces['today'] = (ctx) => herdrSource(ctx).castle()?.todayView() ?? null;
