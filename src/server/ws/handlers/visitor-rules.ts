import type { VisitorRulesClientMsg } from '../../../shared/visitor-rules.js';
import { visitorOf } from '../../visitor-rules/policy.js';
import type { HandlerMap, FeatureHooks } from './types.js';
import { cancelEscort } from '../../visitor-rules/policy.js';

export const visitorRulesHandlers = {
  'visitor.grant'(ctx, c, msg) {
    if (typeof msg.visitor !== 'string' || typeof msg.terminals !== 'boolean' || visitorOf(c)) return;
    const account = ctx.accounts.get(c.accountId);
    const signed = c.authenticated?.() === true || c.localObserver === true;
    if (!signed || !(account?.role === 'admin' || (!c.accountId && signed) || (ctx.features.king && (account?.name ?? c.peer.name) === ctx.features.king))) return;
    const targets = [...ctx.clients.values()].filter(v => visitorOf(v) && (v.id === msg.visitor || v.peer.name === msg.visitor));
    // Names are only safe when they identify exactly one connection.
    if (targets.length !== 1) return;
    targets[0].terminalsGranted = msg.terminals;
    targets[0].peer.visitor = { terminals: msg.terminals };
    ctx.broadcast({ t: 'peer.update', peer: targets[0].peer });
    if (!msg.terminals) targets[0].attached.clear();
  },
} satisfies HandlerMap<VisitorRulesClientMsg>;
export const visitorRulesHooks: FeatureHooks = { closed: (_ctx, c) => cancelEscort(c) };
