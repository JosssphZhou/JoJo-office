// Optional host integration: the standalone visitor demo never imports a host's services.
import type http from 'node:http';
import type { Duplex } from 'node:stream';
import type { Client } from '../office/client.js';
import type { ServerMsg, ClientMsg, FloorView, PeerInfo } from '../../shared/protocol.js';
import type { VisitorClient, VisitorCtx } from './context.js';
import type { Director, DirectorHost } from './demo/director.js';
import type { DemoFloor } from './demo/cast.js';
export interface VisitorExtensions {
  arrivalFloor?(): string | undefined;
  clientId?(req: http.IncomingMessage): string;
  extraPeers?(): PeerInfo[];
  floorView?(floorId: string | undefined, view: FloorView): FloorView;
  incoming?(ctx: VisitorCtx, c: VisitorClient, message: ClientMsg): boolean;
  outbound?(message: ServerMsg, floorId?: string): void;
  director?(host: DirectorHost): Director;
  floors?: readonly DemoFloor[];
  request?(ctx: VisitorCtx, req: http.IncomingMessage, res: http.ServerResponse): boolean;
  upgrade?(req: http.IncomingMessage, socket: Duplex, head: Buffer): boolean;
  authorize?(req: http.IncomingMessage): boolean;
  connected?(ctx: VisitorCtx, c: VisitorClient, req: http.IncomingMessage): void;
  output?(c: Client, msg: ServerMsg): ServerMsg | undefined;
}
