import { federationOf } from '../federation/registry.js';
import { visitorOutput } from '../visitor-rules/policy.js';
import { WebSocket } from 'ws';
import type { Ctx, Messaging, ToastLevel } from './context.js';
import type { Client } from './client.js';
import type { Floor } from '../floor.js';
import type { ServerMsg } from '../../shared/protocol.js';

/** Sending to the browsers in `ctx.clients`: one, everyone, a floor, or someone's neighbors. */
export function messaging(ctx: Ctx): Messaging {
  const output = (c: Client, msg: ServerMsg) => {
    const bridge = federationOf(ctx);
    const federated = bridge ? bridge.output(c, msg) : msg;
    return federated ? visitorOutput(c, federated) : null;
  };
  const sendTo = (c: Client, msg: ServerMsg) => {
    const safe = output(c, msg);
    if (safe && c.ws.readyState === WebSocket.OPEN) c.ws.send(JSON.stringify(safe));
  };
  const broadcast = (msg: ServerMsg, except?: string, droppable = false) => {
    // A merge or red tests anywhere in the building: the pets' moods (server/petmood/) hear of it on every floor.
    if (msg.t === 'merge.celebrate' || msg.t === 'tests.state') for (const f of ctx.floors.values()) f.petMoods?.noteMessage(msg);
    const json = JSON.stringify(msg);
    for (const c of ctx.clients.values()) {
      if (c.id === except || c.ws.readyState !== WebSocket.OPEN) continue;
      if (droppable && c.ws.bufferedAmount > 4 * 1024 * 1024) continue;
      const safe = output(c, msg);
      if (safe) c.ws.send(safe === msg ? json : JSON.stringify(safe));
    }
  };
  const toastAll = (text: string, level: ToastLevel = 'info') => broadcast({ t: 'toast', text, level });
  /** To everyone on one floor. */
  const toFloor = (floor: Floor, msg: ServerMsg, droppable = false) => {
    const json = JSON.stringify(msg);
    for (const c of ctx.clients.values()) {
      if (c.peer.floor !== floor.id || c.ws.readyState !== WebSocket.OPEN) continue;
      if (droppable && c.ws.bufferedAmount > 4 * 1024 * 1024) continue;
      const safe = output(c, msg);
      if (safe) c.ws.send(safe === msg ? json : JSON.stringify(safe));
    }
  };
  const toastFloor = (floor: Floor | undefined, text: string, level: ToastLevel = 'info') => {
    if (floor) toFloor(floor, { t: 'toast', text, level });
  };
  /** To everyone else on the same floor as `c`: nobody on another floor can see them. */
  const toNeighbors = (c: Client, msg: ServerMsg, droppable = false) => {
    if (!c.peer.floor) return;
    const json = JSON.stringify(msg);
    for (const o of ctx.clients.values()) {
      if (o.id === c.id || o.peer.floor !== c.peer.floor || o.ws.readyState !== WebSocket.OPEN) continue;
      if (droppable && o.ws.bufferedAmount > 4 * 1024 * 1024) continue;
      const safe = output(o, msg);
      if (safe) o.ws.send(safe === msg ? json : JSON.stringify(safe));
    }
  };
  /** Tells just this person why their request didn't happen; nothing when there's no error. */
  const warn = (c: Client, error: string | undefined) => {
    if (error) sendTo(c, { t: 'toast', text: error, level: 'warn' });
  };
  return { sendTo, broadcast, toastAll, toFloor, toastFloor, toNeighbors, warn };
}
