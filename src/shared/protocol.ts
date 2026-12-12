import type { FederationVoice } from './federation/protocol.js';
import type { BossHerdrClientMsg } from './protocol/boss-herdr.js';
export * from './protocol/boss-herdr.js';
import type { VisitorRulesClientMsg, VisitorRulesServerMsg } from './visitor-rules.js';
export * from './visitor-rules.js';
import type { LiveTerminalClientMsg, LiveTerminalServerMsg } from './protocol/live-terminal.js';
export * from './protocol/live-terminal.js';
import type { PingSend, PingEvent } from './ping.js';
export * from './ping.js';
import type { CastleClientMsg, CastleServerMsg } from './castle.js';
// Wire protocol between browser and server. Every WebSocket frame is one JSON object.
//
// Each part of the office keeps its state types and its messages in ./protocol/<domain>.ts; this
// file puts them back together, so everything is still imported from here, and makes the two
// unions every frame is one of.

import type { AwayClientMsg, AwayServerMsg } from './protocol/away.js';
import type { BossQueueClientMsg, BossQueueServerMsg } from './boss-queue.js';
import type { AccountsClientMsg, AccountsServerMsg, SignInsClientMsg, TeamClientMsg } from './protocol/accounts.js';
import type { CatClientMsg, CatServerMsg } from './protocol/cat.js';
import type { CelebrationsServerMsg } from './protocol/celebrations.js';
import type { ChangesClientMsg, ChangesServerMsg } from './protocol/changes.js';
import type { FloorClientMsg, FloorServerMsg, PlanClientMsg } from './protocol/floors.js';
import type { GitHubClientMsg, GitHubServerMsg } from './protocol/github.js';
import type { HerdrClientMsg, HerdrServerMsg } from './protocol/herdr.js';
import type { HonorWallServerMsg } from './protocol/honor-wall.js';
import type { MeetingClientMsg, MeetingServerMsg } from './protocol/meetings.js';
import type { OwlClientMsg, OwlServerMsg } from './protocol/owl.js';
import type { PhotoBoothClientMsg, PhotoBoothServerMsg } from './protocol/photo-booth.js';
import type { MailboxServerMsg } from './mailbox.js';
import type { PresenceClientMsg, PresenceServerMsg } from './protocol/presence.js';
import type { QueueClientMsg, QueueServerMsg } from './protocol/queue.js';
import type { GachaClientMsg, GachaServerMsg } from './protocol/gacha.js';
import type { ReceptionClientMsg, ReceptionServerMsg } from './protocol/reception.js';
import type { RooftopClientMsg, RooftopServerMsg } from './protocol/rooftop.js';
import type { SettingsClientMsg, SettingsServerMsg } from './protocol/settings.js';
import type { BallClientMsg, CarClientMsg, DecorClientMsg, DiceClientMsg, DogClientMsg, JukeboxClientMsg, ToysServerMsg, WhiteboardClientMsg } from './protocol/toys.js';
import type { UsageClientMsg, UsageServerMsg } from './protocol/usage.js';
import type { WorkerClientMsg, WorkerServerMsg } from './protocol/workers.js';
import type { WaitingFirstServerMsg } from './protocol/waiting-first.js';

export * from './protocol/accounts.js';
export * from './protocol/agents.js';
export * from './protocol/away.js';
export * from './boss-queue.js';
export * from './protocol/cat.js';
export * from './protocol/celebrations.js';
export * from './protocol/changes.js';
export * from './protocol/floors.js';
export * from './protocol/github.js';
export * from './protocol/herdr.js';
export * from './protocol/honor-wall.js';
export * from './protocol/meetings.js';
export * from './protocol/owl.js';
export * from './protocol/photo-booth.js';
export * from './protocol/presence.js';
export * from './protocol/queue.js';
export * from './protocol/gacha.js';
export * from './protocol/reception.js';
export * from './protocol/rooftop.js';
export * from './protocol/settings.js';
export * from './protocol/toys.js';
export * from './protocol/usage.js';
export * from './protocol/workers.js';
export * from './protocol/waiting-first.js';

export type ClientMsg =
  | BossHerdrClientMsg
  | PingSend
  | VisitorRulesClientMsg
  | BossQueueClientMsg
  | LiveTerminalClientMsg
  | PresenceClientMsg
  | RooftopClientMsg
  | WorkerClientMsg
  | GitHubClientMsg
  | QueueClientMsg
  | MeetingClientMsg
  | FloorClientMsg
  | PlanClientMsg
  | ChangesClientMsg
  | TeamClientMsg
  | AccountsClientMsg
  | SignInsClientMsg
  | SettingsClientMsg
  | UsageClientMsg
  | DecorClientMsg
  | JukeboxClientMsg
  | WhiteboardClientMsg
  | BallClientMsg
  | CarClientMsg
  | DogClientMsg
  | DiceClientMsg
  | HerdrClientMsg
  | CatClientMsg
  | OwlClientMsg
  | AwayClientMsg
  | CastleClientMsg
  | ReceptionClientMsg
  | GachaClientMsg
  | PhotoBoothClientMsg;

export type ServerMsg =
  | FederationVoice
  | PingEvent
  | VisitorRulesServerMsg
  | BossQueueServerMsg
  | LiveTerminalServerMsg
  | HerdrServerMsg
  | OwlServerMsg
  | CastleServerMsg
  | MailboxServerMsg
  | CelebrationsServerMsg
  | PresenceServerMsg
  | RooftopServerMsg
  | WorkerServerMsg
  | GitHubServerMsg
  | QueueServerMsg
  | MeetingServerMsg
  | FloorServerMsg
  | ChangesServerMsg
  | AccountsServerMsg
  | SettingsServerMsg
  | UsageServerMsg
  | ToysServerMsg
  | CatServerMsg
  | AwayServerMsg
  | WaitingFirstServerMsg
  | ReceptionServerMsg
  | HonorWallServerMsg
  | GachaServerMsg
  | PhotoBoothServerMsg;
