// Visitor mode (`agent-office visitor`, see docs/访客模式.md): the office as a place to walk around and
// play in, with made-up employees, for people who are only visiting. The visitor server has a handler
// for the messages below and for nothing else (server/visitor/handlers.ts), and the page never sends
// the rest (client/net.ts).
import type { ClientMsg } from './protocol.js';
import { observerVerdict } from './observer.js';

type MsgType = ClientMsg['t'];

/** The global the visitor server's page sets (to `true`), which client/core/visitor.ts reads before the office is built. */
export const VISITOR_GLOBAL = '__OFFICE_VISITOR__';

/** The cookie the page keeps its language in, so the demo's words come in that language (client/core/visitor.ts sets it). */
export const VISITOR_LANG_COOKIE = 'office-lang';

/**
 * Everything a visitor may send: where they stand and what they do, talking, the pets, the toys and
 * the games, the elevator, and looking at a demo employee's card and screen. A type that isn't here
 * has no handler on the visitor server, so a new message is closed to visitors until someone adds it.
 */
export const VISITOR_ALLOWED = [
  'ping.send', 'ping', 'move', 'profile', 'doing', 'floor.go',
  'act', 'sit', 'emote', 'voice', 'rtc', 'chat',
  'toss', 'gong', 'horn', 'dice.roll',
  'dog.pet', 'cat.pet',
  'ball.take', 'ball.throw', 'car.enter', 'car.leave', 'car.drive', 'car.honk',
  'jukebox.play', 'jukebox.skip', 'jukebox.stop',
  'desk.card', 'live.open', 'live.close', 'live.watch', 'live.scroll',
] as const satisfies readonly MsgType[];

export type VisitorMsgType = (typeof VISITOR_ALLOWED)[number];

const ALLOWED_SET: ReadonlySet<string> = new Set(VISITOR_ALLOWED);
/** What the page asks for by itself in visitor mode, on top of what it does in any view-only office: refused with no notice. */
const QUIET_SET: ReadonlySet<string> = new Set(['map.set', 'worker.attach', 'worker.detach']);

export type VisitorVerdict = 'allow' | 'refuse' | 'quiet';

/** What visitor mode does with a message of type `t`: let it through, refuse it with the notice, or refuse it silently. */
export function visitorVerdict(t: string): VisitorVerdict {
  if (ALLOWED_SET.has(t)) return 'allow';
  return QUIET_SET.has(t) || observerVerdict(t) === 'quiet' ? 'quiet' : 'refuse';
}

export const VISITOR_NOTICE = 'This is not available in visitor mode';
/** The least time between two notices (ms). */
export const VISITOR_NOTICE_EVERY = 10_000;

/** `html` with the visitor flag set for the page's scripts, as the first thing in its head (or in front of everything, with no head). */
export function withVisitor(html: string): string {
  const tag = `<script>window.${VISITOR_GLOBAL}=true;</script>`;
  const head = /<head(\s[^>]*)?>/i.exec(html);
  return head ? html.slice(0, head.index + head[0].length) + tag + html.slice(head.index + head[0].length) : tag + html;
}
