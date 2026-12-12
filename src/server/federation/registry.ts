import type http from 'node:http';
import type { Ctx } from '../office/context.js';
import type { Client } from '../office/client.js';
import type { ClientMsg, ServerMsg } from '../../shared/protocol.js';
export interface Federation {
  input(c: Client, m: ClientMsg): boolean;
  after(c: Client, m: ClientMsg): void;
  output(c: Client, m: ServerMsg): ServerMsg | null;
  http(req: http.IncomingMessage, res: http.ServerResponse): boolean;
  stop(): void;
}
const bridges = new WeakMap<Ctx, Federation>();
export const federationOf = (ctx: Ctx) => bridges.get(ctx);
export const registerFederation = (ctx: Ctx, f: Federation | undefined) => {
  if (f) bridges.set(ctx, f);
  else bridges.delete(ctx);
};
