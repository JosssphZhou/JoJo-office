// Shared by the office and the visitor server: no panes, programs or accounts.
import { randomUUID } from 'node:crypto';
import { PING_KINDS, type PingSend, type PingTarget, type PingEvent } from '../../shared/ping.js';
import { BOARDS } from '../../shared/layout.js';
import type { WorkerInfo, ServerMsg } from '../../shared/protocol.js';
import { throttle, type Client } from '../office/client.js';

interface PingFloor {
  dog?: { view(): { companions?: { id?: string }[] } };
  cat?: unknown;
}
interface PingContext {
  clients: Map<string, Client>;
  floorOf(c: Client): PingFloor | undefined;
  sendTo(c: Client, msg: ServerMsg): void;
}

export function broadcastPing(ctx: PingContext, c: Client, msg: PingSend, workers: readonly WorkerInfo[]) {
  if (!PING_KINDS.includes(msg.kind) || !Array.isArray(msg.at) || msg.at.length !== 3 || !msg.at.every(n => typeof n === 'number' && Number.isFinite(n))) return;
  if (!throttle(c, 'ping.send', 300)) return;
  const floor = ctx.floorOf(c);
  const raw = msg.target;
  let target: PingTarget = { type: 'ground' };
  if (raw && typeof raw === 'object' && 'id' in raw && typeof raw.id === 'string') {
    if (raw.type === 'worker' && workers.some(w => w.id === raw.id)) target = { type: 'worker', id: raw.id };
    if (raw.type === 'pet' && floor && ((raw.id === 'dog' && floor.dog) || (raw.id === 'cat' && floor.cat) || floor.dog?.view().companions?.some(p => p.id === raw.id))) target = { type: 'pet', id: raw.id };
    if (raw.type === 'board' && floor && Object.hasOwn(BOARDS, raw.id)) target = { type: 'board', id: raw.id };
  }
  const event: PingEvent = { t: 'ping', id: randomUUID(), from: c.peer.name, kind: msg.kind, at: [...msg.at] as [number, number, number], target, ts: Date.now() };
  for (const other of ctx.clients.values()) if (!other.out && other.peer.floor === c.peer.floor) ctx.sendTo(other, event);
}
