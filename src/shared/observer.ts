// What a browser may send while the office watches herdr (the `--source herdr` observer). The server
// refuses what isn't allowed (server/herdr/policy.ts) and the page never sends it (net.ts).
import type { ClientMsg } from './protocol.js';

type MsgType = ClientMsg['t'];

/**
 * Only change the office itself: where people stand and what they do, the toys, the signs, the sky,
 * the map. None of these touches a herdr pane, a repository or a program on this machine.
 * `desk.card`, `desk.jump` and `desk.reply` are the staff card: the one way to reach a pane,
 * and each checks that its employee is on your floor. `live.*` is the live desk terminal: the server
 * only takes `live.input` for the one employee whose terminal this connection has open (server/live-terminal/).
 * `away.*` is the boss stepping away from the computer and back: the server takes it only from the boss's
 * signed-in page, and what it tells the main conversation is its own fixed words (server/away/).
 * `owl.call` only has the owl fly to whoever called it, on everyone's page on their floor.
 * `reception.*` rings the lobby's bell or writes a cleaned line in its guestbook, kept in the office's own file.
 * `gacha.draw` spends the lobby's coins on a capsule: the server takes it only from the boss's page (ws/handlers/gacha.ts).
 * `photo.shoot` counts down at the lobby's photo booth; only the boss's signed-in page is then handed a pass to keep the
 * picture (server/photo-booth.ts).
 * `castle.*` ticks off one of the boss's three things for today in its own file, or reads a decision waiting
 * on him: the server takes either only from someone in the castle, which no visitor can reach (server/herdr/castle.ts).
 */
const ALLOWED = [
  'ping.send', 'ping', 'move', 'profile', 'doing', 'floor.go', 'worker.attach', 'worker.detach',
  'act', 'sit', 'carry', 'emote', 'voice', 'rtc', 'chat', 'owl.call',
  'toss', 'gong', 'horn', 'dice.roll',
  'dog.pet', 'dog.name', 'dog.breed', 'dog.coat', 'cat.pet',
  'ball.take', 'ball.throw', 'car.enter', 'car.leave', 'car.drive', 'car.honk',
  'jukebox.play', 'jukebox.skip', 'jukebox.stop',
  'reception.ring', 'reception.sign', 'gacha.draw', 'photo.shoot',
  'wb.open', 'wb.close', 'wb.update', 'wb.pointer',
  'decor.add', 'decor.update', 'decor.remove', 'desk.label',
  'theme.set', 'sky.clock', 'map.set',
  'desk.card', 'desk.jump', 'desk.reply',
  'live.visible', 'live.resize',
  'live.open', 'live.close', 'live.scroll', 'live.image', 'live.watch', 'live.input',
  'away.out', 'away.ride', 'away.back', 'visitor.grant',
  'castle.today.toggle', 'castle.decision.open', 'castle.decision.resolve',
  'boss.decision.open',
] as const satisfies readonly MsgType[];

/**
 * Start, change or remove employees, type into a terminal, or reach outside the office (GitHub,
 * clones, webhooks, upgrades, accounts). Someone asking for one of these gets the notice.
 */
const REFUSED = [
  'worker.spawn', 'worker.resume', 'worker.kill', 'worker.rebuild', 'worker.prompt', 'worker.pr', 'station.prompt', 'term.input',
  'queue.add', 'queue.remove', 'queue.move', 'queue.retry', 'queue.clear', 'queue.limit',
  'meeting.start', 'meeting.stop', 'meeting.clear',
  'gh.merge', 'gh.comment', 'gh.close', 'gh.labels',
  'changes.commit', 'changes.discard', 'changes.pr',
  'floor.add', 'floor.cancel', 'floor.remove', 'floor.projectsDir', 'floor.expand', 'floor.shrink',
  'team.invite', 'team.remove',
  'accounts.invite', 'accounts.cancel', 'accounts.revoke', 'accounts.role', 'accounts.shared',
  'signins.start', 'signins.code', 'signins.cancel', 'signins.token', 'signins.office', 'signins.signout',
  'notify.webhook', 'notify.test', 'machine.limit', 'upgrade.start', 'leaveOnMerge.set', 'prompts.set', 'prompts.agent',
] as const satisfies readonly MsgType[];

/**
 * Things a page asks for without anyone pressing anything (a terminal being resized, a panel
 * refreshing what it shows). Refused like the rest, with no notice, since nobody asked.
 */
const QUIET = [
  'worker.worktree', 'term.typing', 'term.resize',
  'changes.watch', 'changes.unwatch', 'changes.diff',
  'gh.refresh', 'floor.repos', 'team.get', 'accounts.get', 'signins.get', 'upgrade.check', 'limits.refresh',
] as const satisfies readonly MsgType[];

/** Compile-time check: a new message type must be put in one of the three lists above. */
type Unsorted = Exclude<MsgType, (typeof ALLOWED | typeof REFUSED | typeof QUIET)[number]>;
const everyTypeSorted: [Unsorted] extends [never] ? true : Unsorted = true;
void everyTypeSorted;

const ALLOWED_SET: ReadonlySet<string> = new Set(ALLOWED);
const QUIET_SET: ReadonlySet<string> = new Set(QUIET);

export type ObserverVerdict = 'allow' | 'refuse' | 'quiet';

/** What the observer does with a message of type `t`: let it through, refuse it with the notice, or refuse it silently. */
export function observerVerdict(t: string): ObserverVerdict {
  if (ALLOWED_SET.has(t)) return 'allow';
  return QUIET_SET.has(t) ? 'quiet' : 'refuse';
}

export const OBSERVER_NOTICE = 'The office is view-only here: you can’t start or remove employees or type commands. To reply to someone, use their staff card.';
/** The least time between two notices (ms). */
export const OBSERVER_NOTICE_EVERY = 10_000;
