import type { OfficeFeatures } from '../features.js';
import type { ClientMsg, ServerMsg, FloorInfo, FloorView, MapState, PeerInfo, WorkerInfo } from '../protocol.js';
export interface IceServer {
  urls: string | string[];
  username?: string;
  credential?: string;
}
export interface FederationVoice {
  t: 'voice.config';
  iceServers: IceServer[];
  enabled: boolean;
  generation: string;
  peerIds?: string[];
}
export type SceneView = Pick<
  FloorView,
  | 'floor'
  | 'plan'
  | 'decor'
  | 'dog'
  | 'cat'
  | 'ball'
  | 'cars'
  | 'jukebox'
  | 'away'
  | 'reception'
  | 'dice'
  | 'guardGreeting'
  | 'castle'
  | 'owl'
>;
export interface SceneSnapshot {
  map: MapState;
  appearance: OfficeFeatures;
  floors: { info: FloorInfo; view: SceneView }[];
}
export type SocialState = Pick<SceneView, 'ball' | 'cars' | 'jukebox' | 'dice'>;
export interface WorkFloor {
  floorId: string;
  workers: WorkerInfo[];
  screens: Record<string, { snapshot: string; cols: number; rows: number }>;
}
export const SOCIAL_COMMANDS = [
  'ping.send',
  'move',
  'profile',
  'floor.go',
  'act',
  'sit',
  'emote',
  'chat',
  'voice',
  'rtc',
  'toss',
  'gong',
  'horn',
  'dice.roll',
  'ball.take',
  'ball.throw',
  'car.enter',
  'car.leave',
  'car.drive',
  'car.honk',
  'jukebox.play',
  'jukebox.skip',
  'jukebox.stop',
] as const;
export type SocialCommand = Extract<ClientMsg, { t: (typeof SOCIAL_COMMANDS)[number] }>;
export const SOCIAL_EVENTS = [
  'ping',
  'peer.join',
  'peer.update',
  'peer.move',
  'peer.leave',
  'peer.act',
  'peer.emote',
  'chat',
  'rtc',
  'sit.refused',
  'ball',
  'cars',
  'car.move',
  'car.honk',
  'dice.rolled',
  'jukebox',
  'toss',
  'gong',
  'horn',
] as const;
export type SocialEvent = Extract<ServerMsg, { t: (typeof SOCIAL_EVENTS)[number] }>;
export const RPC_PATHS = [
  '/api/room/session',
  '/api/room/members',
  '/api/room/invites',
  '/api/room/grants',
  '/api/room/request',
] as const;
export type RpcPath = (typeof RPC_PATHS)[number];
export type ToCloud =
  | { type: 'federation.hello'; version: 1; epoch: string }
  | { type: 'federation.scene'; epoch: string; revision: number; scene: SceneSnapshot }
  | { type: 'federation.work'; epoch: string; seq: number; floors: WorkFloor[] }
  | {
      type: 'federation.ambient';
      epoch: string;
      floors: { floorId: string; dog: SceneView['dog']; cat: SceneView['cat']; away?: SceneView['away'] }[];
    }
  | { type: 'federation.peers'; epoch: string; peers: PeerInfo[] }
  | { type: 'federation.social'; epoch: string; from: string; message: SocialCommand }
  | {
      type: 'federation.rpc';
      epoch: string;
      id: string;
      method: 'GET' | 'POST' | 'DELETE';
      path: RpcPath;
      body?: unknown;
    };
export type FromCloud =
  | { type: 'federation.ready'; epoch: string; peers: PeerInfo[]; iceServers: IceServer[] }
  | { type: 'federation.event'; epoch: string; event: SocialEvent; to?: string; floorId?: string }
  | { type: 'federation.state'; epoch: string; floorId: string; to?: string; state: SocialState }
  | { type: 'federation.result'; epoch: string; id: string; status: number; body: unknown };
