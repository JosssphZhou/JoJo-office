import type { WebSocket } from 'ws';
import { newClient } from '../office/client.js';
import type { Client } from '../office/client.js';
import type { Ctx } from '../office/context.js';
import type { VisitorClient, VisitorCtx } from '../visitor/context.js';
import { Bucket } from '../visitor/limits.js';
import { handlers, hooks } from '../visitor/handlers.js';
import { lastThrow } from '../dice.js';
import type { PeerInfo, ClientMsg, ServerMsg } from '../../shared/protocol.js';
import type { SocialCommand, SocialState } from '../../shared/federation/protocol.js';
import { socialCommand } from '../../shared/federation/validation.js';
/** The original local owner gets handler state, not another connection or another avatar. */
export class CloudSocial {
  private owner?: VisitorClient;
  constructor(
    private host: {
      ctx(): VisitorCtx | undefined;
      sendOwner(msg: ServerMsg, to: string, floorId: string | undefined): void;
    },
  ) {}
  private context(): VisitorCtx {
    const ctx = this.host.ctx()!;
    const clients = new Map(ctx.clients);
    if (this.owner) clients.set(this.owner.id, this.owner);
    const sendTo = (c: Client, msg: ServerMsg) =>
      c === this.owner ? this.host.sendOwner(msg, c.id, c.peer.floor) : ctx.sendTo(c, msg);
    return {
      ...ctx,
      clients,
      sendTo,
      warn: (c, error) => {
        if (error) sendTo(c, { t: 'toast', text: error, level: 'warn' });
      },
    };
  }
  bind(peer: PeerInfo) {
    if (this.owner?.id !== peer.id) {
      this.remove();
      this.owner = Object.assign(newClient(peer.id, {} as WebSocket, { accountId: undefined, admin: false }, peer), {
        lang: 'en' as const,
        address: 'federated-owner',
        bucket: new Bucket(),
      });
    } else {
      if (this.owner.peer.floor !== peer.floor) this.leaving(this.owner);
      this.owner.peer = peer;
    }
  }
  private leaving(c: VisitorClient) {
    const ctx = this.context(),
      floor = ctx.floorOf(c);
    const after = hooks.map((h) => h.leaving?.(ctx as unknown as Ctx, c, floor as never));
    for (const action of after) if (typeof action === 'function') action();
  }
  remove() {
    if (!this.owner) return;
    const ctx = this.context(),
      c = this.owner;
    this.leaving(c);
    for (const h of hooks) h.closed?.(ctx as unknown as Ctx, c);
    for (const f of ctx.floors.values()) for (const h of hooks) h.closedOn?.(ctx as unknown as Ctx, c, f as never);
    this.owner = undefined;
  }
  run(c: VisitorClient, msg: SocialCommand) {
    if (!Object.hasOwn(handlers, msg.t)) return;
    (handlers[msg.t as keyof typeof handlers] as (ctx: VisitorCtx, c: VisitorClient, m: ClientMsg) => void)(
      this.context(),
      c,
      msg,
    );
  }
  cloud(c: VisitorClient, msg: ClientMsg) {
    const command = socialCommand(msg);
    if (!command || command.t === 'rtc') return false;
    this.run(c, command);
    return true;
  }
  local(msg: SocialCommand) {
    if (!this.owner || !this.owner.bucket.take()) return;
    if (msg.t === 'floor.go') return;
    this.run(this.owner, msg);
  }
  state(floorId: string): SocialState | undefined {
    const ctx = this.context(),
      floor = ctx.floors.get(floorId);
    if (!floor) return;
    return {
      ball: floor.court.state(),
      cars: floor.garage.state(),
      jukebox: floor.jukebox.state(),
      ...(lastThrow(floor) ? { dice: lastThrow(floor) } : {}),
    };
  }
}
