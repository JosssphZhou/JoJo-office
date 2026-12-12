import { guardMove, guardGreetingHooks, guardGreetingView } from './guard-greeting.js';
import type { OfficeFeatures } from '../../../shared/features.js';
import type { BossHerdrClientMsg } from '../../../shared/protocol/boss-herdr.js';
import { bossHerdrHooks, bossHerdrMessage } from './boss-herdr.js';
import { visitorRulesHandlers, visitorRulesHooks } from './visitor-rules.js';
import { awayHandlers, awayAct, awayView } from './away.js';
import { liveTerminalHandlers, liveTerminalHooks } from './live-terminal.js';
// Every message a browser can send, by type, and the features that keep something per person on a
// floor. A new feature adds its handler file and a line here.
import type { ClientMsg } from '../../../shared/protocol.js';
import { accountsHandlers } from './accounts.js';
import { bossQueueHandlers, bossQueueHooks } from './boss-queue.js';
import { ballHandlers, ballHooks, ballView } from './ball.js';
import { carHandlers, carHooks, carsView } from './car.js';
import { catHandlers, catView } from './cat.js';
import { changesHandlers, changesHooks } from './changes.js';
import { decorHandlers, decorView } from './decor.js';
import { diceHandlers, diceView } from './dice.js';
import { dogHandlers, dogView } from './dog.js';
import { floorHandlers, projectView } from './floors.js';
import { gachaHandlers, gachaHooks, gachaProfile, gachaView } from './gacha.js';
import { githubHandlers, issuesView, pullsView } from './github.js';
import { herdrHandlers, owlView } from './herdr.js';
import { honorView } from './honor-wall.js';
import { jukeboxHandlers, jukeboxView } from './jukebox.js';
import { meetingHandlers, meetingView } from './meetings.js';
import { owlHandlers } from './owl.js';
import { photoBoothHandlers, photosView } from './photo-booth.js';
import { planHandlers, planView } from './plan.js';
import { pingHandlers } from './ping.js';
import { presenceHandlers } from './presence.js';
import { queueHandlers, queueView } from './queue.js';
import { receptionHandlers, receptionView } from './reception.js';
import { rooftopHandlers } from './rooftop.js';
import { servicesView, settingsHandlers } from './settings.js';
import { signinsHandlers } from './signins.js';
import { teamHandlers } from './team.js';
import { usageHandlers } from './usage.js';
import { whiteboardHandlers, whiteboardHooks, whiteboardView } from './whiteboard.js';
import { jailView, workerHandlers, workerHooks, workersView } from './workers.js';
import { castleHandlers, castleView, todayView } from './castle.js';
import { waitingFirstView } from './waiting-first.js';
import type { FeatureHooks, HandlerMap, ViewPieces } from './types.js';

// Personal targets reuse a channel and join only when their server feature is enabled.
export const targets: readonly { feature: keyof OfficeFeatures; handle: (ctx: import('../../office/context.js').Ctx, c: import('../../office/client.js').Client, msg: ClientMsg) => boolean }[] = [
  { feature: 'bossHerdr', handle: bossHerdrMessage },
];

/** Each domain's handlers put together, in alphabetical order. */
export const handlers: HandlerMap<Exclude<ClientMsg, BossHerdrClientMsg>> = {
  ...visitorRulesHandlers,
  ...accountsHandlers,
  ...bossQueueHandlers,
  ...awayHandlers,
  ...ballHandlers,
  ...carHandlers,
  ...castleHandlers,
  ...catHandlers,
  ...changesHandlers,
  ...decorHandlers,
  ...diceHandlers,
  ...dogHandlers,
  ...floorHandlers,
  ...gachaHandlers,
  ...githubHandlers,
  ...herdrHandlers,
  ...liveTerminalHandlers,
  ...jukeboxHandlers,
  ...meetingHandlers,
  ...owlHandlers,
  ...photoBoothHandlers,
  ...planHandlers,
  ...pingHandlers,
  ...presenceHandlers,
  move: guardMove,
  // In the herdr office the dressing room only takes the prizes the lobby's capsule machine has given (gacha.ts).
  profile: gachaProfile,
  act: awayAct,
  ...queueHandlers,
  ...receptionHandlers,
  ...rooftopHandlers,
  ...settingsHandlers,
  ...signinsHandlers,
  ...teamHandlers,
  ...usageHandlers,
  ...whiteboardHandlers,
  ...workerHandlers,
};

/**
 * The features that keep something per person on a floor, in the order they let go of it when
 * someone leaves the floor or the office (see FeatureHooks): the order the office has always done it in.
 */
export const features: readonly FeatureHooks[] = [guardGreetingHooks, visitorRulesHooks, bossHerdrHooks, liveTerminalHooks, workerHooks, changesHooks, whiteboardHooks, ballHooks, carHooks, bossQueueHooks, gachaHooks];

/** What someone arriving on a floor is sent (see office/views.ts): a piece from each feature, in the order it has always gone out. */
export const views: ViewPieces = {
  away: awayView,
  guardGreeting: guardGreetingView,
  project: projectView,
  workers: workersView,
  issues: issuesView,
  pulls: pullsView,
  queue: queueView,
  decor: decorView,
  plan: planView,
  services: servicesView,
  dog: dogView,
  cat: catView,
  ball: ballView,
  cars: carsView,
  jail: jailView,
  jukebox: jukeboxView,
  whiteboard: whiteboardView,
  meeting: meetingView,
  owl: owlView,
  castle: castleView,
  today: todayView,
  waitingFirst: waitingFirstView,
  reception: receptionView,
  dice: diceView,
  honor: honorView,
  gacha: gachaView,
  photos: photosView,
};
