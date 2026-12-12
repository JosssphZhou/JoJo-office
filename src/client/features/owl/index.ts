// The owl (信鸮): the main conversation, as a snowy owl in the loft (see shared/protocol/owl.ts). It
// sits on its perch by the boss's desk and turns its head to whoever comes up to the loft; it flies
// each errand the main conversation really runs (a letter to the employee a task went to, a look at
// a returned task's screen, a turn over the PR board when a pull request merges), and while the main
// conversation waits for the boss it sits on the boss's desk by a letter with a red dot. A click on it,
// or E by it, opens its staff card and terminal, as for any employee (press.ts). The call key brings it
// to fly along by you, and it flies home after a while (summon.ts, call.ts, follow.ts). It wears no name tag: it's
// known by its looks. Only with AGENT_OFFICE_OWL=1 (features.owl).
import { visiting } from '../../shared/visitor';
import { installOwlScenery } from '../room/owl-scenery';
import * as THREE from 'three';
import type { OwlView, WorkerInfo } from '../../../shared/protocol';
import type { Ctx } from '../../core/context';
import { features } from '../../core/features';
import { hintTitle, key, onE } from '../../core/hint';
import type { Parts } from '../../core/parts';
import { tr } from '../../i18n';
import { store } from '../../state';
import { LOFT } from '../../../shared/layout';
import { CASTLE_FLOOR } from '../../../shared/castle';
import { modalOpen, toast } from '../../ui/dom';
import type { Interactable } from '../../world/types';
import { HOME_SCALE } from './call';
import { SPOT } from './follow';
import { planTrip, pose, MAX_HELPERS, PHASES, type Flight, type Plan, type Spot } from './flight';
import { letter, OwlModel } from './model';
import { OwlPress, owlState, type OwlState } from './press';
import { installNews } from './news';
import { summonOwl, owlName } from './summon';
import { BALCONY_IN, PERCH_SPOT, WAIT_LETTER, WAIT_SPOT, inLoft, officePlaces, perchStand } from './world';

// The kind of thing you can use that this defines (see InteractKinds in world/types.ts).
declare module '../../world/types' {
  interface InteractKinds {
    owl: true;
  }
}

/** How long a delivered letter stays on the desk after the owl is home (ms). */
const LETTER_STAYS_MS = 25_000;
/** How near its perch (or the boss's desk, waiting) you stand for E to reach it (m). */
const NEAR = 1.4;

export interface OwlPart {
  /** The main conversation's worker, for its staff card, by id. */
  worker(id: string): WorkerInfo | undefined;
  /** The owl's model and the id its card opens for, while it's drawn. */
  pickable(): { id: string; root: THREE.Object3D } | undefined;
}

const NONE: OwlPart = { worker: () => undefined, pickable: () => undefined };

/** The shortest turn from angle `a` to `b`. */
const turn = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
const smooth = (k: number) => k * k * (3 - 2 * k);
/** How long the owl takes to go from where the call had it into an errand that comes up meanwhile (ms). */
const BLEND_MS = 1000;

export function installOwl(ctx: Ctx, parts: Pick<Parts, 'peers' | 'staffCard' | 'pointer' | 'worlds'>): OwlPart {
  if (!features.owl) return NONE;
  if (visiting()) { installOwlScenery(ctx); return NONE; }
  const { scene } = ctx;
  const here = () => ctx.inOffice() || store.floor === CASTLE_FLOOR;
  const owl = new OwlModel(0.8);
  const helpers = Array.from({ length: MAX_HELPERS }, () => new OwlModel(0.5));
  const stand = perchStand();
  const waitLetter = letter(true);
  waitLetter.position.copy(WAIT_LETTER.at);
  waitLetter.rotation.y = WAIT_LETTER.yaw;
  for (const o of [owl.root, ...helpers.map((h) => h.root), stand, waitLetter]) {
    o.visible = false;
    scene.add(o);
  }
  // It flies about on its own, not on the building: there to aim at by itself. E reaches it by its home
  // (the perch, or the boss's desk while it waits), wherever it is; an empty perch says there's no main
  // conversation.
  const it: Interactable = { kind: 'owl', x: PERCH_SPOT.at.x, y: LOFT.y, z: PERCH_SPOT.at.z, radius: NEAR };
  for (const o of [owl.root, stand]) o.traverse((c) => (c.userData.interact = it));
  // Up on its perch it's over the room: the overview, which cuts that away, still draws it as it flies down.
  for (const o of [owl.root, ...helpers.map((h) => h.root)]) o.traverse((c) => (c.userData.overviewKeep = true));
  ctx.usables.add({ usable: () => (here() ? [it] : []), pickable: () => owl.root });
  ctx.usables.add({ usable: () => [], pickable: () => stand });

  /** Letters put down on desks, by the employee they're for, until they're cleared away. */
  const letters = new Map<string, { group: THREE.Group; deskId: string; until: number }>();
  let plan: Plan | null = null;
  let planKey = '';
  /** Where its head idly looks next, and when. */
  let idleLook = 0;
  let nextIdle = 0;
  /** Watching someone, it glances away now and then: by how much, until when, and when next. */
  let glance = 0;
  let glanceUntil = 0;
  let nextGlance = 0;
  let yaw = PERCH_SPOT.yaw;
  /** The merge it last scattered confetti for. */
  let cheered = -1;
  /** Whether an errand is under way, from takeoff till it has settled back in. */
  let flying = false;
  /** The errand the owl broke off on its way home to answer a call: the rest of it isn't flown. */
  let broke = -1;
  /** An errand that came up while the call had the owl: it goes from there into the errand, over BLEND_MS. */
  const blendFrom = new THREE.Vector3();
  let blendScale = HOME_SCALE;
  let blendAt = -Infinity;
  /** How visible it is flying by its caller (see follow.ts). */
  let fade = 1;

  const view = (): OwlView | null => store.owl;
  const home = (): Spot => (view()?.waiting ? WAIT_SPOT : PERCH_SPOT);
  const places = () => officePlaces(home(), () => ctx.world().desks);
  const summon = summonOwl(ctx, parts, {
    here: () => here() && !!view(),
    press: () => use(),
    // With a reply it brought, the call key opens it.
    read: () => news.news.unread && (use(), true),
    hoot: () => ctx.sound.owlHoot({ x: owl.root.position.x, y: owl.root.position.y, z: owl.root.position.z }),
  });
  const yours = () => summon.call.who === '';
  const news = installNews(ctx, {
    besideYou: () => yours() && summon.call.phase === 'beside',
    withYou: () => yours() && summon.call.phase !== 'idle' && summon.call.phase !== 'leaving',
    bring: () => summon.bring(),
  });
  /** The reply it brought is open in its card: closed again, the owl flies home. */
  let reading = false;
  const state = (): OwlState => owlState(!!view(), !!view()?.waiting, flying, summon.call.phase === 'beside');
  /** E at it, or a click: its card, and flying by you it stays a while longer. */
  const use = () => {
    summon.call.touch(performance.now() / 1000);
    press.press(state());
  };

  // E: the card the click opens (the staff card's open), and whether it did.
  const press = new OwlPress({
    open: () => {
      const id = view()?.workerId;
      if (!id) return false;
      parts.staffCard.open(id);
      return parts.staffCard.openId() === id;
    },
    missing: () => toast(tr('Main conversation not found'), 'warn'),
  });
  ctx.interactions.define('owl', {
    reach: 3,
    // With no main conversation there's no terminal to offer: E only says so (as the letter slot does when it's off).
    hint: () => ({ k: `owl|${state()}`, parts: [hintTitle(owlName()), state() === 'missing' ? '' : key('E', tr('Terminal'))] }),
    use: onE(() => use()),
  });
  /** Whether you're still by its home, for a press held while it flew. */
  const nearHome = () => {
    const h = home().at;
    return inLoft(ctx.player.pos) && Math.hypot(ctx.player.pos.x - h.x, ctx.player.pos.z - h.z) < NEAR + 0.6;
  };

  function leaveLetter(f: Flight, spot: Spot, now: number) {
    if (!f.workerId || !spot.letter) return;
    const deskId = view()?.trip?.stops.find((s) => s.workerId === f.workerId)?.deskId ?? '';
    let l = letters.get(f.workerId);
    if (!l) {
      const group = letter(false);
      group.position.copy(spot.letter.at);
      group.rotation.y = spot.letter.yaw;
      scene.add(group);
      l = { group, deskId, until: 0 };
      letters.set(f.workerId, l);
    }
    l.until = now + LETTER_STAYS_MS;
  }

  /** Who the owl turns its head to at home: the nearest person up in the loft. */
  function someoneInLoft(): THREE.Vector3 | null {
    const near: THREE.Vector3[] = [];
    if (inLoft(ctx.player.pos)) near.push(ctx.player.pos);
    for (const r of parts.peers.remotes.values()) if (inLoft(r.person.root.position)) near.push(r.person.root.position);
    const at = owl.root.position;
    near.sort((a, b) => a.distanceToSquared(at) - b.distanceToSquared(at));
    return near[0] ?? null;
  }

  ctx.ticks.add('others', ({ dt, now }) => {
    const v = view();
    const shown = !!v && here();
    // The perch stays up with no main conversation: there's something to walk up to and be told so.
    stand.visible = ctx.inOffice();
    waitLetter.visible = shown && !!v?.waiting;
    const h = home();
    // E reaches it at home, or flying by whoever called it; while it flies to or from them, not at all. By
    // you, anything else you could use where you stand comes first.
    const call = summon.call;
    const at = call.phase === 'beside' ? owl.root.position : h.at;
    it.x = at.x;
    it.z = at.z;
    it.y = call.phase === 'beside' ? at.y - SPOT.up : LOFT.y;
    it.off = call.phase === 'coming' || call.phase === 'leaving' || (call.phase === 'beside' && call.who === '' && !summon.nothingElseNear(it));
    if (!shown) {
      call.drop();
      flying = false;
      owl.root.visible = false;
      for (const h of helpers) h.root.visible = false;
      press.tick(state(), nearHome(), modalOpen());
      news.tick(owl.root, false);
      return;
    }
    const pl = places();
    const trip = v.trip;
    const key = trip ? `${trip.id}|${store.floor}|${v.waiting}` : '';
    if (key !== planKey) {
      planKey = key;
      plan = trip ? planTrip(trip, store.floor, pl) : null;
      // An errand takes it back from whoever called it.
      if (trip && call.away) {
        call.drop();
        blendFrom.copy(owl.root.position);
        blendScale = owl.root.scale.x;
        blendAt = now;
      }
    }
    const t = (performance.now() - store.owlStart) / 1000;
    const flights = plan && t < plan.ms / 1000 + 0.5 ? plan.flights : [];
    const main = flights[0];
    // A call takes it off its errand at once. Out of sight (out of the building), it comes back in by the balcony door.
    const called = summon.step(now / 1000, { at: owl.root.visible ? owl.root.position : BALCONY_IN, yaw }, h);
    if (called && main && plan && plan.tripId !== broke) {
      broke = plan.tripId;
      // The errand is only the picture of work already done: a letter it hadn't put down yet is on the desk all the same.
      if (main.letter && main.stay.kind === 'desk') leaveLetter(main, main.stay.spot, now);
    }
    flying = flights.length > 0 && plan?.tripId !== broke;
    // Flying by its caller, its card open keeps it there.
    const cardOpen = modalOpen() && parts.staffCard.openId() === v.workerId;
    if (call.phase === 'beside' && cardOpen) call.touch(now / 1000);
    // Its card opened is the reply read; once it's closed after that, the owl flies home. Till then it stays by you.
    if (cardOpen && news.news.unread) {
      news.news.read();
      reading = call.phase === 'beside' && yours();
    }
    if (reading && !cardOpen) {
      reading = false;
      summon.home();
    }
    if (news.news.unread && call.phase === 'beside' && yours()) call.touch(now / 1000);
    press.tick(state(), nearHome(), modalOpen());
    const models = [owl, ...helpers];
    models.forEach((m, i) => {
      if (i === 0 && called) {
        m.root.visible = true;
        m.root.position.copy(called.at);
        m.root.scale.setScalar(called.scale);
        yaw = called.yaw;
        m.root.rotation.y = yaw;
        m.wantSpread = called.spread;
        m.flapping = called.flapping;
        m.wantLean = called.lean;
        m.wantLook = 0;
        // Bringing you a reply, with a letter in its beak.
        m.carry(news.news.unread && yours());
        fade = summon.fade(fade, dt, called.at);
        m.opacity = fade;
        m.update(dt);
        return;
      }
      if (i === 0) {
        m.root.scale.setScalar(HOME_SCALE);
        fade = 1;
        m.opacity = 1;
      }
      const f = i === 0 && plan?.tripId === broke ? undefined : flights[i];
      if (!f) {
        if (i > 0) {
          m.root.visible = false;
          return;
        }
        // At home: on the perch, or waiting on the boss's desk.
        const h = home();
        m.root.visible = true;
        m.root.position.copy(h.at);
        m.wantSpread = 0;
        m.flapping = false;
        m.wantLean = 0;
        m.carry(false);
        yaw += turn(yaw, h.yaw) * (1 - Math.exp(-6 * dt));
        m.root.rotation.y = yaw;
        // Turned to whoever's in the loft, else looking about now and then.
        const who = someoneInLoft();
        if (who) {
          if (now >= nextGlance) {
            glance = (Math.random() < 0.5 ? -1 : 1) * (0.5 + Math.random() * 0.4);
            glanceUntil = now + 700 + Math.random() * 500;
            nextGlance = now + 3000 + Math.random() * 3000;
          }
          const at = turn(yaw, Math.atan2(who.x - h.at.x, who.z - h.at.z)) + (now < glanceUntil ? glance : 0);
          m.wantLook = THREE.MathUtils.clamp(at, -2.3, 2.3);
        } else {
          if (now >= nextIdle) {
            idleLook = Math.random() < 0.4 ? 0 : (Math.random() * 2 - 1) * 1.6;
            nextIdle = now + 2500 + Math.random() * 4000;
          }
          m.wantLook = idleLook;
        }
        m.update(dt);
        return;
      }
      const p = pose(f, pl.home, t, pl);
      m.root.visible = p.visible;
      m.root.position.copy(p.at);
      const blend = i === 0 ? (now - blendAt) / BLEND_MS : 1;
      if (blend < 1) {
        m.root.position.lerpVectors(blendFrom, p.at, smooth(blend));
        m.root.scale.setScalar(THREE.MathUtils.lerp(blendScale, HOME_SCALE, smooth(blend)));
        m.root.visible = true;
      }
      if (i === 0) {
        yaw += turn(yaw, p.yaw) * (1 - Math.exp(-8 * dt));
        m.root.rotation.y = yaw;
      } else m.root.rotation.y = p.yaw;
      m.wantSpread = p.spread;
      m.flapping = p.flapping;
      m.wantLean = p.atDesk ? p.lean : p.lean * p.spread;
      m.carry(p.letter && p.visible);
      // At a desk it looks down at what it came for; flying, straight ahead.
      m.wantLook = 0;
      // Over the PR board it scatters confetti with the merge's fireworks, once as it gets there.
      if (i === 0 && f.stay.kind === 'circle' && p.visible && t - f.delay >= PHASES.takeoff + PHASES.out && cheered !== plan!.tripId) {
        cheered = plan!.tripId;
        ctx.confetti.burst(p.at.x, p.at.y + 0.6, p.at.z, 40);
      }
      if (p.dropped && f.stay.kind === 'desk') leaveLetter(f, f.stay.spot, now);
      m.update(dt);
    });
    news.tick(owl.root, true);
    // Letters are cleared once their time is up, and only drawn on the floor of the desk they're on.
    for (const [id, l] of letters) {
      if (now > l.until) {
        scene.remove(l.group);
        letters.delete(id);
        continue;
      }
      l.group.visible = !!ctx.world().desks.get(l.deskId)?.laptopAnchor.parent && store.workers.has(id);
    }
  });

  // On another floor the desks are other people's: no letter from this one stays behind.
  store.on('floor', () => {
    summon.call.drop();
    for (const l of letters.values()) scene.remove(l.group);
    letters.clear();
  });

  // For trying it from the console or a headless browser: __owl.show(view) sets what the server would send.
  (window as unknown as Record<string, unknown>).__owl = {
    show: (o: OwlView | null) => {
      store.owl = null;
      store.apply({ t: 'owl', owl: o });
    },
    model: owl,
    call: summon.call,
    news: news.news,
    helpers,
    letters,
  };

  return {
    // Its card is the main conversation's, titled so (shared/worker-title.ts), whatever its pane is labelled.
    worker: (id) => (view()?.workerId === id ? { ...view()!.worker, topic: undefined, mainPane: true } : undefined),
    pickable: () => {
      const v = view();
      return v && owl.root.visible ? { id: v.workerId, root: owl.root } : undefined;
    },
  };
}
