// Every message a visitor's browser can send, by type: exactly the ones shared/visitor.ts lists, and no
// others. Typing into a terminal, replying to an employee, going to a pane, hiring, the task queue,
// GitHub and the building's settings have no handler here, so a message asking for one of them goes
// nowhere (see dispatch in connection.ts).
//
// Walking about, the pets, the ball, the cars and the roof are the office's own handlers
// (ws/handlers/*), which only pass things between browsers and keep a floor's toys. The elevator and
// the demo employees' cards and screens are the visitor office's own.
import type { ClientMsg } from '../../shared/protocol.js';
import { ROOF } from '../../shared/rooftop.js';
import type { VisitorMsgType } from '../../shared/visitor.js';
import { DICE_EVERY_MS } from '../../shared/dice.js';
import type { Client } from '../office/client.js';
import { throttle } from '../office/client.js';
import type { Ctx } from '../office/context.js';
import { arrivalSpot, str } from '../office/input.js';
import { ballHandlers, ballHooks } from '../ws/handlers/ball.js';
import { carHandlers, carHooks } from '../ws/handlers/car.js';
import { catHandlers } from '../ws/handlers/cat.js';
import { diceHandlers } from '../ws/handlers/dice.js';
import { dogHandlers } from '../ws/handlers/dog.js';
import { jukeboxHandlers } from '../ws/handlers/jukebox.js';
import { broadcastPing } from '../ping/broadcast.js';
import { presenceHandlers } from '../ws/handlers/presence.js';
import { rooftopHandlers } from '../ws/handlers/rooftop.js';
import type { FeatureHooks } from '../ws/handlers/types.js';
import type { VisitorClient, VisitorCtx } from './context.js';

type Handler<T extends ClientMsg['t'] = ClientMsg['t']> = (ctx: VisitorCtx, c: VisitorClient, msg: Extract<ClientMsg, { t: T }>) => void;

/**
 * One of the office's own handlers, given the visitor office in place of the office: it uses only what
 * both have (who is in, sending to them, the floor's toys). tests/visitor-play.test.ts sends every one
 * of these through a real connection.
 */
const own = <T extends ClientMsg['t']>(handler: (ctx: Ctx, c: Client, msg: Extract<ClientMsg, { t: T }>) => void): Handler<T> => (ctx, c, msg) => handler(ctx as unknown as Ctx, c, msg);

/** At most once every `ms` for each visitor. */
const paced = <T extends ClientMsg['t']>(key: string, ms: number, handler: Handler<T>): Handler<T> => (ctx, c, msg) => {
  if (throttle(c, key, ms)) handler(ctx, c, msg);
};

/** The demo employee `id`, if it sits on the floor `c` is on. */
const onMyFloor = (ctx: VisitorCtx, c: VisitorClient, id: unknown): string | undefined => {
  const workerId = str(id, 64);
  return workerId && c.peer.floor && ctx.director.workers(c.peer.floor, c.lang).some((worker) => worker.id === workerId) ? workerId : undefined;
};

export const handlers: { [T in VisitorMsgType]: Handler<T> } = {
  'ping.send'(ctx, c, msg) { broadcastPing(ctx, c, msg, ctx.director.workers(c.peer.floor, c.lang)); },
  ping: own(presenceHandlers.ping),
  move: own(presenceHandlers.move),
  profile: paced('profile', 1000, own(presenceHandlers.profile)),
  doing: own(presenceHandlers.doing),
  act: own(presenceHandlers.act),
  sit: own(presenceHandlers.sit),
  emote: own(presenceHandlers.emote),
  // In voice or not, muted or not. Nobody shares a screen here: the office TV shows nothing a visitor picked.
  voice(ctx, c, msg) {
    c.peer.voice = !!msg.voice;
    c.peer.muted = !!msg.muted;
    c.peer.sharing = false;
    ctx.broadcast({ t: 'peer.update', peer: c.peer });
  },
  rtc: own(presenceHandlers.rtc),
  // What visitors type to each other: kept in memory, a line a second at most, and off altogether with --no-chat.
  chat(ctx, c, msg) {
    if (ctx.opts.chat && throttle(c, 'chat', 1000)) presenceHandlers.chat(ctx as unknown as Ctx, c, msg);
  },

  'floor.go'(ctx, c, msg) {
    if (msg.floor === ROOF) return ctx.goToRoof(c);
    const floor = ctx.floors.get(str(msg.floor, 64));
    if (!floor) ctx.warn(c, 'No such floor');
    else ctx.goToFloor(c, floor, arrivalSpot(msg.at));
  },

  toss: own(rooftopHandlers.toss),
  gong: own(rooftopHandlers.gong),
  horn: own(rooftopHandlers.horn),
  // The dice on the lobby's table: the office throws them, and the throw goes to everyone on the floor.
  'dice.roll': paced('dice', DICE_EVERY_MS, own(diceHandlers['dice.roll'])),
  'dog.pet': own(dogHandlers['dog.pet']),
  'cat.pet': own(catHandlers['cat.pet']),
  'ball.take': own(ballHandlers['ball.take']),
  'ball.throw': own<'ball.throw'>(ballHandlers['ball.throw']),
  'car.enter': own(carHandlers['car.enter']),
  'car.leave': own<'car.leave'>(carHandlers['car.leave']),
  'car.drive': own(carHandlers['car.drive']),
  'car.honk': own(carHandlers['car.honk']),
  // The jukebox plays its own tunes only: a stream's address is never taken from a visitor.
  'jukebox.play': paced('jukebox', 1500, (ctx, c, msg) => jukeboxHandlers['jukebox.play'](ctx as unknown as Ctx, c, { t: 'jukebox.play', ...(typeof msg.track === 'string' ? { track: msg.track } : {}) })),
  'jukebox.skip': paced('jukebox', 1500, own(jukeboxHandlers['jukebox.skip'])),
  'jukebox.stop': paced('jukebox', 1500, own(jukeboxHandlers['jukebox.stop'])),

  // A demo employee's card: its made-up last lines. Nothing is read from a pane.
  'desk.card'(ctx, c, msg) {
    const workerId = onMyFloor(ctx, c, msg.workerId);
    const card = workerId && ctx.director.card(workerId, c.lang, c.peer.floor);
    if (card) ctx.sendTo(c, { t: 'desk.card', ...card });
  },
  // Its terminal: the screen the demo wrote, sent whole now and line by line after (see DirectorHost.toViewers). There is nothing to type into.
  'live.open'(ctx, c, msg) {
    const workerId = onMyFloor(ctx, c, msg.workerId);
    const frame = workerId && ctx.director.frame(workerId, c.lang, 0, c.peer.floor);
    if (!workerId) return;
    // A source may announce its worker before the first asynchronous terminal snapshot arrives.
    c.live = workerId;
    c.liveAway = 0;
    if (frame) ctx.sendTo(c, { t: 'live.frame', workerId, ...frame });
  },
  'live.close'(_ctx, c) {
    c.live = undefined;
    c.liveAway = 0;
  },
  // The wheel on it: up into what the demo printed earlier, down again, or straight back to the latest. The screen it shows is the visitor's own; nobody else's moves.
  'live.scroll'(ctx, c, msg) {
    const workerId = c.live;
    if (!workerId || msg.workerId !== workerId) return;
    const lines = typeof msg.lines === 'number' && Number.isFinite(msg.lines) ? Math.trunc(Math.max(-200, Math.min(200, msg.lines))) : 0;
    const was = c.liveAway ?? 0;
    const away = msg.bottom === true ? 0 : Math.max(0, Math.min(ctx.director.scrollable(workerId, c.lang), was - lines));
    if (away === was) return;
    c.liveAway = away;
    const frame = ctx.director.frame(workerId, c.lang, away, c.peer.floor);
    if (frame) ctx.sendTo(c, { t: 'live.frame', workerId, ...frame });
    ctx.sendTo(c, { t: 'live.scrolled', workerId, away });
  },
  // Which laptops the page can see. Every laptop's screen goes to the whole floor already.
  'live.watch'() {},
};

/** What a visitor lets go of when they leave a floor or the office: the ball, a car's seat, an open terminal. */
export const hooks: readonly FeatureHooks[] = [
  { leaving: (_ctx, c) => void ((c as VisitorClient).live = undefined) },
  ballHooks,
  carHooks,
];
