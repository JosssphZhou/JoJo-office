import { federationOf } from '../federation/registry.js';
import { visitorMessage } from '../visitor-rules/policy.js';
import { lanMessage } from '../lan-visitor/messages.js';
import { observerMessage } from '../herdr/policy.js';
import type { ClientMsg } from '../../shared/protocol.js';
import type { Ctx } from '../office/context.js';
import type { Client } from '../office/client.js';
import { handlers, targets } from './handlers/index.js';

type AnyHandler = (ctx: Ctx, c: Client, msg: ClientMsg) => void;

/**
 * Hands a message to the handler for its type. Only a string that is one of the map's own keys is
 * a type, so a message that says it's a `constructor` or a `__proto__` goes nowhere, like one of a
 * type nobody handles, and so does one whose type only turns into a key (`['ping']`).
 */
export function dispatch(ctx: Ctx, c: Client, msg: ClientMsg): void {
  if (lanMessage(ctx, c, msg)) return;
  if (visitorMessage(ctx, c, msg)) return;
  if (typeof msg.t !== 'string') return;
  for (const target of targets) if (ctx.features[target.feature] && target.handle(ctx, c, msg)) return;
  if (!Object.hasOwn(handlers, msg.t)) return;
  if (observerMessage(ctx, c, msg)) return;
  if (federationOf(ctx)?.input(c, msg)) return;
  (handlers as Record<string, AnyHandler>)[msg.t](ctx, c, msg);
  federationOf(ctx)?.after(c, msg);
}
