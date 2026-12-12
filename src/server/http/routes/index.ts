import { buliChatRoute } from './buli-chat.js';
import { buliLiveRoute } from './buli-live.js';
import { buliVoiceRoute } from './buli-voice.js';
import { desktopLoginRoute } from './desktop-login.js';
import { bossHerdrRoute } from './boss-herdr.js';
// Every HTTP route the office answers, in the order they're tried: a new route goes where it has to
// come in that order (see http/router.ts). The public ones are tried first, then the sign-in check,
// then the rest; the last one answers every path left with the client bundle, or a 404.
import type { OfficeFeatures } from '../../../shared/features.js';
import type { Route } from '../router.js';
import { awayConfig } from '../../away/config.js';
import { awayRoute } from './away.js';
import { agentRoutes } from './agents.js';
import { authRoutes } from './auth.js';
import { bossOfficeRoutes } from './bossoffice.js';
import { boardBotsRoutes } from './boardbots.js';
import { doraemonRoutes } from './doraemon.js';
import { fileRoutes } from './files.js';
import { githubRoutes } from './github.js';
import { levelCardRoutes } from './level-cards.js';
import { linearRoutes } from './linear.js';
import { mailboxRoute } from './mailbox.js';
import { meetingRoutes } from './meetings.js';
import { pingAssetsRoute, pingLocalRoute } from './ping.js';
import { pageRoutes } from './pages.js';
import { photoBoothRoutes } from './photo-booth.js';
import { projectorRoutes } from './projector.js';
import { searchRoutes } from './search.js';
import { serverRoomRoutes } from './serverroom.js';
import { serviceRoutes } from './services.js';
import { staffRoutes } from './staff.js';
import { robotRoutes } from './robot.js';
import { roomRoutes } from './room.js';
import { counselorRoutes } from './counselor.js';
import { workBoardsRoutes } from './workboards.js';

export const routes: readonly Route[] = [
  // Anyone.
  pingLocalRoute,
  pingAssetsRoute,
  awayRoute,
  desktopLoginRoute,
  authRoutes.login,
  authRoutes.loginOptions,
  authRoutes.join,
  authRoutes.claimable,
  authRoutes.claim,
  authRoutes.link,
  authRoutes.logout,
  pageRoutes.health,
  pageRoutes.assets,
  pageRoutes.login,
  pageRoutes.claim,
  pageRoutes.join,
  pageRoutes.favicon,
  // Signed in.
  authRoutes.whoami,
  agentRoutes.models,
  fileRoutes.image,
  fileRoutes.whiteboardFile,
  fileRoutes.termDrop,
  fileRoutes.changedFile,
  fileRoutes.docs,
  searchRoutes.search,
  serviceRoutes.forwards,
  roomRoutes.noRoom,
  githubRoutes.github,
  projectorRoutes.latest,
  projectorRoutes.video,
  doraemonRoutes.latest,
  doraemonRoutes.video,
  serverRoomRoutes.status,
  staffRoutes.doc,
  meetingRoutes.room,
  meetingRoutes.doc,
  meetingRoutes.grills,
  bossHerdrRoute,
  bossOfficeRoutes.balatro,
  bossOfficeRoutes.webStatus,
  bossOfficeRoutes.web,
  mailboxRoute,
  robotRoutes.status,
  robotRoutes.send,
  robotRoutes.say,
  buliChatRoute,
  buliVoiceRoute,
  buliLiveRoute,
  counselorRoutes.say,
  counselorRoutes.said,
  linearRoutes.board,
  boardBotsRoutes.board,
  workBoardsRoutes.boards,
  photoBoothRoutes.handIn,
  photoBoothRoutes.photo,
  levelCardRoutes.page,
  levelCardRoutes.data,
  levelCardRoutes.figures,
  levelCardRoutes.photos,
  pageRoutes.office,
  pageRoutes.lite,
  pageRoutes.bundle,
];

/** What a part of the office answers when it is off: nothing, so its paths fall through to the bundle's 404. */
const PERSONAL: { feature: keyof OfficeFeatures; routes: readonly Route[] }[] = [
  { feature: 'bossHerdr', routes: [bossHerdrRoute] },
  { feature: 'projector', routes: [projectorRoutes.latest, projectorRoutes.video] },
  { feature: 'serverRoom', routes: [serverRoomRoutes.status] },
  { feature: 'meetingRoom', routes: [meetingRoutes.room, meetingRoutes.doc] },
  { feature: 'bossOffice', routes: [bossOfficeRoutes.balatro, bossOfficeRoutes.webStatus, bossOfficeRoutes.web] },
  { feature: 'doraemon', routes: [doraemonRoutes.latest, doraemonRoutes.video] },
  { feature: 'mailbox', routes: [mailboxRoute] },
  { feature: 'robot', routes: Object.values(robotRoutes) },
  { feature: 'counselor', routes: Object.values(counselorRoutes) },
  { feature: 'workBoards', routes: [workBoardsRoutes.boards] },
];

/** `routes` without those of the personal parts that are off (see shared/features.ts): the Balatro routes are not even registered unless the boss's office is on, nor the letter slot unless it is. */
export function routesFor(features: OfficeFeatures, env?: NodeJS.ProcessEnv): readonly Route[] {
  const off = new Set(PERSONAL.filter((p) => !features[p.feature]).flatMap((p) => p.routes));
  return routes.filter((r) => !off.has(r) && (r !== awayRoute || !!awayConfig(env)));
}
