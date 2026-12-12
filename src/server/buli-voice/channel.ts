import type { Ctx } from '../office/context.js';
import type { Client } from '../office/client.js';
import { officeNav } from '../../shared/nav.js';
import { DOG_RADII } from '../../shared/dog-body.js';
import { BULI_VOICE_IDLE_MS, isBuliCall } from '../../shared/buli-voice.js';
import { dogAt, legSeconds, type DogState } from '../../shared/dog.js';
import { LocalRecognizer } from './runtime.js';

interface Channel { recognizer: LocalRecognizer; peer?: string; floor?: string; activeUntil: number; expires: number }
const channels = new WeakMap<Ctx, Channel>();
export function channelOf(ctx: Ctx): Channel {
  let channel = channels.get(ctx);
  if (!channel) { channel = { recognizer: new LocalRecognizer(), activeUntil: 0, expires: 0 }; channels.set(ctx, channel); }
  return channel;
}
export function closeChannel(ctx: Ctx, peer: string) {
  const ch = channelOf(ctx);
  if (ch.peer !== peer) return;
  ch.peer = undefined; ch.activeUntil = 0; ch.expires = 0;
  ch.recognizer.stop();
}
export async function hear(ctx: Ctx, c: Client, pcm: string) {
  const ch = channelOf(ctx);
  const floor = ctx.floorOf(c);
  if (ch.peer !== c.id || ch.expires < Date.now() || !floor || ch.floor !== c.peer.floor || c.peer.y > 1) return null;
  ch.expires = Date.now() + 30_000;
  const wake = ch.activeUntil < Date.now();
  // A background close, sign-out, floor change or new channel during recognition invalidates the result.
  const gone = () => ch.peer !== c.id || ch.floor !== c.peer.floor || c.out || c.lanVisitor || c.peer.visitor;
  // Pick spots with a dog's own clearance: a spot a person fits in can be too tight for the dog beside a sofa.
  const nav = officeNav(floor.plan?.shape ?? 0, Math.max(...Object.values(DOG_RADII)) + .25);
  // Checking the whole call takes about half a second more, so on the keyword alone it turns round to the caller
  // and wags, like a dog that heard something like its name. Running over waits for the check; it keeps wagging until
  // the check is back (on a busy machine that takes seconds), for 6 s at most, and is let go at once when it says no.
  // `facing` is when its face will have come round to the caller, once it has been told to turn.
  let facing = 0;
  let turned = false;
  const heard = () => {
    if (gone()) return;
    const here = floor.dog.here();
    const at = nav.nearestWalkable(floor.dog.outside());
    const face = Math.atan2(c.peer.x - at[0], c.peer.z - at[1]);
    const was = headingOf(floor.dog.view());
    // Under a desk, it dashes out the way it went in to look round.
    const out = Math.hypot(at[0] - here[0], at[1] - here[1]) > .05;
    turned = floor.dog.direct({ to: { at, face }, act: 'wag', hurry: out, call: true, holdMs: 6000, feeling: floor.dog.view().feeling });
    if (!turned) return;
    // Coming out from under a desk, it looks round once it's out.
    const way = out ? floor.dog.view() : undefined;
    facing = Date.now() + (way?.path?.length ? legSeconds(way) * 1000 + turnMs(lastHeading(way.path), face) : turnMs(was, face));
  };
  const letGo = () => { if (turned) floor.dog.release(); };
  const r = await ch.recognizer.recognize(pcm, wake, wake ? heard : undefined).catch((error: unknown) => { letGo(); throw error; });
  if (gone()) { letGo(); return null; }
  if (!wake) { ch.activeUntil = Date.now() + BULI_VOICE_IDLE_MS; return { text: r.text, wake: false }; }
  if (!isBuliCall(r)) { letGo(); return { wake: false, text: '' }; }
  // It always looks at the caller before it runs: the keyword alone may have missed, or not have it round yet.
  if (!facing) heard();
  const wait = Math.min(TURN_MS, facing - Date.now());
  if (wait > 0) {
    await new Promise((done) => setTimeout(done, wait));
    if (gone()) { letGo(); return null; }
  }
  const came = comeToBoss(ctx, c);
  if (!came) { letGo(); return { wake: false, text: '' }; }
  ch.activeUntil = Date.now() + BULI_VOICE_IDLE_MS;
  return { wake: true, text: '' };
}

/** Buli runs over and sits in front of the boss: on a spoken call, and when Gemini Live hears it called over. */
export function comeToBoss(ctx: Ctx, c: Client): boolean {
  const floor = ctx.floorOf(c);
  if (!floor) return false;
  const nav = officeNav(floor.plan?.shape ?? 0, Math.max(...Object.values(DOG_RADII)) + .25);
  const p = c.peer;
  // As far as it can really get: otherwise it stops short a few metres away.
  const front = nav.nearestWalkable([p.x + Math.sin(p.rotY) * 1.4, p.z + Math.cos(p.rotY) * 1.4]);
  const spot = nav.route(floor.dog.here(), front, true).at(-1) ?? front;
  // Hearing its name is not news about the office: keep its actual mood when answering the call.
  return floor.dog.direct({ to: { at: spot, face: Math.atan2(p.x - spot[0], p.z - spot[1]) }, act: 'sit', hurry: true, call: true, holdMs: 4 * BULI_VOICE_IDLE_MS, feeling: floor.dog.view().feeling });
}

/** Up to how long it looks at its caller before it runs over: the page has its face round by then. */
const TURN_MS = 400;

/** Which way the dog faces now, as the page shows it (unknown without a leg). */
function headingOf(s: DogState | undefined): number | undefined {
  return s?.path?.length ? dogAt(s, s.elapsed / 1000).heading : undefined;
}

/** Which way it goes along the last stretch of a way. */
function lastHeading(path: [number, number][]): number | undefined {
  for (let i = path.length - 1; i > 0; i--) {
    const dx = path[i][0] - path[i - 1][0], dz = path[i][1] - path[i - 1][1];
    if (Math.hypot(dx, dz) > 1e-6) return Math.atan2(dx, dz);
  }
  return undefined;
}

/**
 * How long the page takes to bring its face round from `from` to within 20° of `to`, at most TURN_MS: it turns
 * at up to 6.5 rad/s, easing off over the last 45° (TURN_RATE and the easing in client/features/dog/world.ts).
 */
function turnMs(from: number | undefined, to: number): number {
  if (from === undefined) return TURN_MS;
  const a = Math.abs(Math.atan2(Math.sin(to - from), Math.cos(to - from)));
  if (a < .35) return 0;
  return Math.min(TURN_MS, 1000 * (Math.max(0, a - .78) / 6.5 + Math.log(Math.min(a, .78) / .35) / 9));
}
