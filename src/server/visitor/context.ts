import type { VisitorExtensions } from './extensions.js';
// What the parts of the visitor server share: who is in, the floors, the demo, and sending to browsers.
// It is a small cousin of the office's own context (office/context.ts) with none of its services:
// no accounts, no building of checkouts, no workers, no GitHub, no sign-ins.
import type { Client } from '../office/client.js';
import type { Spot } from '../office/input.js';
import type { MapPlan } from '../../shared/maps/index.js';
import type { ChatLine, FloorInfo, ServerMsg } from '../../shared/protocol.js';
import type { Director } from './demo/director.js';
import type { VisitorFloor } from './floor.js';
import type { IceSource } from './ice.js';
import type { Lang } from './lang.js';
import type { Bucket } from './limits.js';

export interface VisitorOptions {
  host: string;
  port: number;
  /** The client bundle to serve, instead of the built one (tests). */
  publicDir?: string;
  /** Where the toys keep what they remember (the dog's name, what the jukebox plays). A new folder under the system's temp folder unless given. */
  stateDir?: string;
  /** The most people in the office at once; the next one waits at the door. */
  maxVisitors: number;
  /** The most connections from one address. */
  maxPerAddress: number;
  /** Behind a proxy that sets X-Forwarded-For (a tunnel, a platform's router): the visitor's address is read from it. */
  trustProxy: boolean;
  /** The header the router in front names each visitor's address in (`fly-client-ip`, `cf-connecting-ip`), in lower case. */
  addressHeader?: string;
  /** Whether visitors can type to each other. */
  chat: boolean;
  /** STUN and TURN servers for voice: `turn:user:pass@host:3478` and the like. */
  turn: string[];
  /** A coturn `static-auth-secret`: each visitor gets a TURN login of their own that stops working after a day. */
  turnSecret?: string;
  /** A Cloudflare Realtime TURN key: the office asks Cloudflare for a day's login with it (see ice.ts). */
  turnCloudflare?: { keyId: string; token: string };
  /** How Cloudflare is asked, instead of the network (tests). */
  fetch?: typeof fetch;
  /** The demo's dice (tests). */
  seed?: number;
}

/** One visitor's browser. */
export interface VisitorClient extends Client {
  lang: Lang;
  /** The address they came from, for the limit on connections from one address. */
  address: string;
  /** The demo employee whose terminal this page has open. */
  live?: string;
  /** How many lines up from the latest they have scrolled it (0: following along). */
  liveAway?: number;
  /** How much they may still send (see limits.ts). */
  bucket: Bucket;
}

type ToastLevel = Extract<ServerMsg, { t: 'toast' }>['level'];

export interface VisitorCtx {
  extensions?: VisitorExtensions;
  opts: VisitorOptions;
  publicDir: string;
  clients: Map<string, VisitorClient>;
  floors: Map<string, VisitorFloor>;
  director: Director;
  /** What was said lately, kept in memory only. */
  chat: { add(line: ChatLine): void; recent(n: number): ChatLine[] };
  /** The building is always the office map. */
  maps: { plan(): MapPlan };
  ice: IceSource;

  sendTo(c: Client, msg: ServerMsg): void;
  broadcast(msg: ServerMsg, except?: string, droppable?: boolean): void;
  toFloor(floor: { id: string }, msg: ServerMsg, droppable?: boolean): void;
  toastFloor(floor: { id: string } | undefined, text: string, level?: ToastLevel): void;
  toNeighbors(c: Client, msg: ServerMsg, droppable?: boolean): void;
  warn(c: Client, error: string | undefined): void;
  /** To some of the people in the office, each in their own language. */
  localized(to: (c: VisitorClient) => boolean, msg: (lang: Lang) => ServerMsg, droppable?: boolean): void;

  floorOf(c: Client): VisitorFloor | undefined;
  floorInfos(lang: Lang): FloorInfo[];
  /** The elevator's counts changed: everyone hears, at most a few times a second. */
  floorsChanged(): void;
  goToFloor(c: VisitorClient, floor: VisitorFloor, at?: Spot, force?: boolean): void;
  goToRoof(c: VisitorClient): void;
}
