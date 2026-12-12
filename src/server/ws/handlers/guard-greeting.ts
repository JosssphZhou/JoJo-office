import { GUARD_POST, GUARD_RANGE, atStairMouth, type GuardGreeting } from '../../../shared/guard-greeting.js';
import { awaySource } from '../../away/index.js';
import type { Ctx } from '../../office/context.js';
import type { Client } from '../../office/client.js';
import { presenceHandlers } from './presence.js';
import type { FeatureHooks } from './types.js';

interface Post { state: GuardGreeting; owner?: string; greeted: Set<string> }
const offices = new WeakMap<Ctx, Map<string, Post>>();
function posts(ctx: Ctx) {
  let all = offices.get(ctx);
  if (!all) offices.set(ctx, all = new Map());
  return all;
}
function post(ctx: Ctx, floor: string): Post {
  const all = posts(ctx);
  let p = all.get(floor);
  if (!p) all.set(floor, p = { state: { sequence: 0, since: 0, yielding: false, bow: false, facing: GUARD_POST.rotY }, greeted: new Set() });
  return p;
}
/** Same configured boss as away, but a name supplied by an anonymous browser is never authority. The lobby's capsule machine draws for the same one (gacha.ts). */
export function boss(ctx: Ctx, c: Client) {
  if (c.out || c.visitorMode || c.peer.lite || (!c.localObserver && c.authenticated?.() !== true)) return false;
  // localObserver is stamped only by the trusted loopback + Host + Origin check.
  // A shared-password session also identifies the owner without needing a king costume.
  if (c.localObserver || !c.accountId) return true;
  const name = awaySource(ctx)?.name || ctx.features.king;
  return !!name && ctx.accounts.get(c.accountId)?.name === name;
}
function tell(ctx: Ctx, floor: string, p: Post) {
  for (const c of ctx.clients.values()) if (c.peer.floor === floor) ctx.sendTo(c, { t: 'guard.greeting', floor, state: { ...p.state }, now: Date.now() });
}
function release(ctx: Ctx, c: Client) {
  for (const [floor, p] of posts(ctx)) {
    p.greeted.delete(c.id);
    if (p.owner !== c.id) continue;
    p.owner = undefined;
    p.state = { ...p.state, yielding: false };
    tell(ctx, floor, p);
  }
}
/** Whether this connection walks through the guard: told to it alone, whenever that changes. */
const passing = new WeakMap<Client, boolean>();
function pass(ctx: Ctx, c: Client) {
  const yes = boss(ctx, c);
  if (passing.get(c) !== yes) { passing.set(c, yes); ctx.sendTo(c, { t: 'guard.pass', pass: yes }); }
  return yes;
}
export const guardMove: typeof presenceHandlers.move = (ctx, c, msg) => {
  presenceHandlers.move(ctx, c, msg);
  if (!pass(ctx, c)) { release(ctx, c); return; }
  const floor = c.peer.floor;
  if (!floor || !ctx.floors.has(floor)) return;
  const p = post(ctx, floor), { x, y, z } = c.peer;
  const ground = Math.abs(y) < .5, distance = Math.hypot(x - GUARD_POST.x, z - GUARD_POST.z);
  if (ground && distance > GUARD_RANGE.rearm) p.greeted.delete(c.id);
  const look = { facing: Math.atan2(x - GUARD_POST.x, z - GUARD_POST.z), target: { x, z } };
  if (p.owner === c.id && !atStairMouth(x, y, z)) {
    p.owner = undefined; p.state = { ...p.state, yielding: false }; tell(ctx, floor, p);
  } else if (!p.owner && atStairMouth(x, y, z, GUARD_RANGE.reach)) {
    // Only a first approach across the hall bows; from the stairs, the loft, or back again, just step aside.
    const bow = ground && !p.greeted.has(c.id);
    p.greeted.add(c.id); p.owner = c.id;
    p.state = { sequence: p.state.sequence + (bow ? 1 : 0), since: Date.now(), yielding: true, bow, ...look };
    tell(ctx, floor, p);
  } else if (p.owner === c.id) {
    p.state = { ...p.state, ...look };
    tell(ctx, floor, p);
  }
};
export const guardGreetingView = (ctx: Ctx, floor: { id: string } | undefined) => {
  const p = floor && posts(ctx).get(floor.id);
  return p ? { ...p.state, now: Date.now() } : undefined;
};
export const guardGreetingHooks: FeatureHooks = {
  arrived: (ctx, c) => { pass(ctx, c); },
  closed: release,
  leaving: (ctx, c) => { release(ctx, c); },
};
