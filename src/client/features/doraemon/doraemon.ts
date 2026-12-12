import { tr } from '../../i18n';
// Courier in the office: loaded only when he's on (see index.ts). He goes about his day as shared/doraemon.ts
// has it for this floor and this moment, the same in every browser: walking between his patch beside the
// long table and the main aisle, eating, showing off gadgets and flying. What's yours alone is on top of
// that: he waits for and goes round whoever's in his way (crowd.ts), turns to wave at you and hands you a
// cookie (react.ts), and E opens his pocket (pocket.ts), when he turns to you and holds a gadget up.
// Nobody else sees your Floor Portal or your flight.

import * as THREE from 'three';
import { ACT_SECONDS, doraemonAt, doraemonDay, FLIGHT, flightAt, floorSeed, WALK_SPEED, type DoraemonAct, type DoraemonDoing, type DoraemonFlight, type DoraemonGadget, type DoraemonPose } from '../../../shared/doraemon';
import type { Pt } from '../../../shared/nav';
import type { Ctx } from '../../core/context';
import { aside, hintTitle, key, onE } from '../../core/hint';
import { isTyping } from '../../player';
import { store } from '../../state';
import { toast } from '../../ui/dom';
import type { Collider, Interactable } from '../../world/types';
import { OVERVIEW } from '../overview';
import { gather, KEEP, steer, youKeep, type Spot } from './crowd';
import { AnywhereDoor, DOOR_OPEN, DOOR_RISE } from './door';
import { attachFace, type Expression } from './face';
import type { DoraemonDeps } from './index';
import { buildCourier, cookie } from './model';
import { pose, type Motion } from './motion';
import { openPocket, pocketOpen } from './pocket';
import { copterHat, gadgets } from './props';
import { Greeter } from './react';

// The kinds of thing you can use that this defines (see InteractKinds in world/types.ts).
declare module '../../world/types' {
  interface InteractKinds {
    doraemon: true;
  }
}

/** How much bigger than life the overview draws him, to be found from that far up (the pets get the same). */
const OVERVIEW_SCALE = 1.6;
/**
 * Half the width of what you bump into round him, in either view: with your own 0.32 m, about a meter from his
 * middle. In first person he keeps further off himself (youKeep), but walk up to him and you can come this near.
 */
const BODY = 0.6;
/** How fast he turns (rad/s). */
const TURN = 5;
/** Meters a step of his short legs takes him. */
const STRIDE = 0.2;
/** Further than this from where his day has him (meters), he's simply put there: a floor away, or the page asleep a while. */
const JUMP = 6;
/** Seconds the flight kit keeps you up, and how fast it lifts you while you hold Space, and lets you down. */
const FLIGHT_SECONDS = 30;
const RISE = 3;
const SINK = 0.9;
/** The player's gravity (player/index.ts), cancelled while the copter holds you up. */
const GRAVITY = 18;
/** Seconds a cookie he hands you takes to get to you. */
const GIFT_SECONDS = 0.5;

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Where he should be this frame and what he should be doing (see `target`). */
interface Goal {
  x: number;
  y: number;
  z: number;
  heading: number;
  doing: DoraemonDoing;
  for: number;
  flight: DoraemonFlight;
}

export function startDoraemon(ctx: Ctx, deps: DoraemonDeps) {
  const rig = buildCourier();
  const food = cookie();
  rig.hand.add(food);
  const held = gadgets();
  for (const g of Object.values(held)) rig.hand.add(g);
  // His own flight kit, on top of his head while he flies.
  const hat = copterHat();
  hat.position.y = 0.33;
  hat.visible = false;
  rig.head.add(hat);
  const props = { food, gadgets: held, hat };
  const face = attachFace(rig.head);
  /** The expression his face was last told, when he blinks next, and until when he looks surprised (performance.now() seconds). */
  let expr: Expression | null = null;
  let nextBlink = 0;
  let startled = 0;
  const root = rig.root;
  root.visible = false;
  if (OVERVIEW) root.scale.setScalar(OVERVIEW_SCALE);
  ctx.scene.add(root);
  const door = new AnywhereDoor();
  ctx.scene.add(door.group);
  // The cookie he hands you, on its way from his hand to you.
  const gift = cookie();
  gift.visible = false;
  ctx.scene.add(gift);
  let giftFrom: THREE.Vector3 | null = null;
  let giftT = 0;

  // In reach from further than he lets you come (youKeep, set each frame), so E works wherever he's stopped for you.
  const REACH_MORE = 0.5;
  const interactable: Interactable = { kind: 'doraemon', x: 0, z: 0, radius: youKeep('third') + REACH_MORE };
  // What the mouse picks him by: an invisible box round him, which rays still hit.
  const pick = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.2, 0.6), new THREE.MeshBasicMaterial({ visible: false }));
  pick.position.y = 0.6;
  pick.userData.interact = interactable;
  root.add(pick);
  root.userData.interact = interactable;
  const here = () => root.visible;
  /**
   * His body, as what you bump into: you walk round him, never through him (nor, in first person, your
   * view through his head). Kept in the office's colliders only while he's on his feet on your floor; a
   * fence reaching up out of reach, so nobody lands on his head and confetti falls past him.
   */
  const solid: Collider = { minX: 0, maxX: 0, minZ: 0, maxZ: 0, top: 51, fence: true };
  let solidOn = false;
  function solidify(on: boolean) {
    if (on === solidOn) return;
    solidOn = on;
    const colliders = ctx.office.colliders;
    if (on) colliders.push(solid);
    else {
      const i = colliders.indexOf(solid);
      if (i >= 0) colliders.splice(i, 1);
    }
  }
  ctx.usables.add({ usable: () => (here() ? [interactable] : []), pickable: () => root });

  /** Where he's drawn: where his day has him, give or take who's been in his way and stopping to wave at you. */
  const shown = { x: 0, y: 0, z: 0, heading: 0, placed: false, floor: '', steps: 0, pace: 0, waited: 0 };
  /** Holding a gadget up for you: since when (performance.now()), or 0. */
  let pocketSince = 0;
  /** What he's doing as he's drawn (by the clock, or pinned), for the hint. */
  let last: Motion | null = null;
  /** Held in one pose where he stands, for screenshots (from the debug handle below). */
  let pinned: { doing: Motion; heading: number; since: number } | null = null;
  /** Milliseconds added to the clock his day goes by, for screenshots (from the debug handle below). */
  let offset = 0;
  /** The act he's in the middle of, timed on this page's clock from when he got to its spot; and which leg's act (its `at`) he last began. */
  let acting: { act: DoraemonAct; gadget: DoraemonGadget; flight: DoraemonFlight; spot: Pt; settle: number; start: number } | null = null;
  let begun = -1;
  const greeter = new Greeter();
  const others: Spot[] = [];
  const eye = new THREE.Vector3();
  const people = function* () {
    for (const v of deps.workers()) yield v;
    for (const p of deps.peers()) yield p;
  };
  const walkable = (x: number, z: number) => ctx.world().nav.walkable(x, z);

  /** What he's doing now, by the clock, on this floor. */
  function now(): DoraemonPose {
    return doraemonAt(floorSeed(store.floor ?? ''), Date.now() + offset, ctx.world().nav);
  }

  ctx.ticks.add('others', ({ dt }) => {
    const visible = ctx.inOffice() && !ctx.upTop() && !!store.floor;
    root.visible = visible;
    door.update(dt);
    tossGift(dt);
    if (!visible) return solidify(false);
    face.update(dt);
    if (shown.floor !== store.floor) {
      shown.floor = store.floor ?? '';
      shown.placed = false;
      door.hide();
    }
    const clock = performance.now() / 1000;
    const want = now();
    // His act begins once he's at its spot, however late he got there, and he does all of it.
    const atSpot = Math.hypot(want.spot[0] - shown.x, want.spot[1] - shown.z) < 0.25 && shown.y < 0.01;
    if (!pinned && !pocketSince && want.doing !== 'walk' && begun !== want.at && atSpot) {
      acting = { act: want.act, gadget: want.gadget, flight: want.flight, spot: want.spot, settle: want.settle, start: clock - (want.for < 0.6 ? want.for : 0) };
      begun = want.at;
    }
    if (acting && clock - acting.start >= ACT_SECONDS[acting.act]) acting = null;
    const goal = target(want, clock);
    const you = ctx.player.pos;
    const keep = youKeep(ctx.player.view);
    const toYou = Math.atan2(you.x - shown.x, you.z - shown.z);
    const flying = goal.y > 0 || shown.y > 0.01;
    const react = greeter.update(clock, Math.hypot(you.x - shown.x, you.z - shown.z), !flying && !pocketSince && !pinned && goal.doing !== 'gadget', keep);
    if (react.gave) handOver();

    // ---- Where he goes ----
    const gap = Math.hypot(goal.x - shown.x, goal.z - shown.z);
    let moved = 0;
    if (!shown.placed || gap > JUMP) {
      Object.assign(shown, { x: goal.x, y: goal.y, z: goal.z, heading: goal.heading, placed: true, waited: 0 });
    } else if (flying) {
      // Up in the air, out of everyone's way: straight where the copter takes him.
      const k = 1 - Math.exp(-dt * 10);
      moved = gap * k;
      shown.x += (goal.x - shown.x) * k;
      shown.z += (goal.z - shown.z) * k;
      shown.y += (goal.y - shown.y) * k;
      if (goal.y === 0 && shown.y < 0.005) shown.y = 0;
    } else {
      // On foot: at his pace, quicker when he's behind, round whoever's in his way.
      const busy = !!pocketSince || react.hold || !!pinned;
      const speed = WALK_SPEED * (gap > 0.3 ? Math.min(1.9, 1 + (gap - 0.3) * 0.8) : 1);
      // You, where your eyes are: in first person the camera, which he must never walk into.
      gather(others, ctx.usables.lists(), people(), ctx.player.view === 'first' ? ctx.camera.getWorldPosition(eye) : you, keep);
      // Someone's walked right into him (a dog, mostly): that makes him jump.
      if (others.some((o) => Math.hypot(o.x - shown.x, o.z - shown.z) < (o.keep ?? KEEP) * 0.8)) startled = clock + 0.8;
      const step = steer(shown, goal, busy ? 0 : speed * dt, dt, shown.waited, others, walkable);
      moved = step.moved;
      if (!busy && moved > 1e-5 && gap > 0.05) shown.heading = rotate(shown.heading, Math.atan2(goal.x - shown.x, goal.z - shown.z), dt);
      shown.x = step.x;
      shown.z = step.z;
      shown.waited = step.waited;
    }
    const pace = flying ? 0 : moved / Math.max(dt, 1e-3) / WALK_SPEED;
    shown.pace += (pace - shown.pace) * (1 - Math.exp(-dt * 10));
    shown.steps += flying ? 0 : moved / STRIDE;

    // ---- What he's doing, and which way he faces ----
    let doing: Motion = goal.doing;
    let since = goal.for;
    if (!flying && shown.pace > 0.2) doing = 'walk';
    else if (doing === 'walk') doing = 'stand';
    let facing = flying ? goal.heading : moved > 1e-5 ? shown.heading : goal.doing === 'walk' ? shown.heading : goal.heading;
    if (pinned) {
      doing = pinned.doing;
      since = (performance.now() - pinned.since) / 1000;
      facing = pinned.heading;
      if (doing === 'walk') shown.steps += dt * 2.6;
    }
    if (pocketSince) {
      doing = 'pocket';
      since = (performance.now() - pocketSince) / 1000;
    }
    if (pocketSince || react.hold || (react.look && doing === 'stand')) facing = toYou;
    shown.heading = rotate(shown.heading, facing, dt);
    root.position.set(shown.x, shown.y, shown.z);
    solidify(!flying);
    Object.assign(solid, { minX: shown.x - BODY, maxX: shown.x + BODY, minZ: shown.z - BODY, maxZ: shown.z + BODY });
    interactable.radius = keep + REACH_MORE;
    root.rotation.y = shown.heading;
    interactable.x = shown.x;
    interactable.z = shown.z;
    last = doing;
    const cue = pose(
      rig,
      {
        doing,
        t: since,
        clock,
        steps: shown.steps,
        pace: pinned?.doing === 'walk' ? 1 : shown.pace,
        gadget: acting?.gadget ?? want.gadget,
        wave: react.wave || peekWave(goal),
        offer: react.offer,
        look: react.look && !flying ? wrap(toYou - shown.heading) : null,
      },
      props,
    );
    // You coming up on him catches him by surprise for a moment, before the wave.
    if (react.wave > 0 && react.wave < 0.15) startled = Math.max(startled, clock + 0.35);
    const shows: Expression = clock < startled ? 'surprise' : cue.expr;
    if (shows !== expr) face.set((expr = shows));
    face.look(cue.x, cue.y);
    if (clock >= nextBlink) {
      if (nextBlink) face.blink();
      nextBlink = clock + 3 + Math.random() * 3;
    }
  });

  /** Turns from `from` toward `to` at his turning speed. */
  function rotate(from: number, to: number, dt: number): number {
    const turn = wrap(to - from);
    return from + Math.sign(turn) * Math.min(Math.abs(turn), TURN * dt);
  }

  /**
   * Where he should be and what he should be doing: his act, on this page's clock, while he's at it;
   * otherwise where his day has him, but never off the floor before he's begun a flight himself.
   */
  function target(want: DoraemonPose, clock: number): Goal {
    if (acting) {
      const t = clock - acting.start;
      const [x, z] = acting.spot;
      if (acting.act === 'fly') return { ...flightAt(acting.flight, acting.spot, acting.settle, t), doing: 'fly', for: t, flight: acting.flight };
      return { x, y: 0, z, heading: acting.settle, doing: acting.act, for: t, flight: acting.flight };
    }
    if (want.doing === 'fly') return { x: want.spot[0], y: 0, z: want.spot[1], heading: want.settle, doing: 'stand', for: 0, flight: want.flight };
    // Done with this one (or not got to it yet): standing about where it was.
    return { x: want.x, y: want.y, z: want.z, heading: want.heading, doing: want.doing === 'walk' ? 'walk' : 'stand', for: want.for, flight: want.flight };
  }

  /** Up at the loft's glass, he waves in at the boss's office: how far into it, or 0. */
  function peekWave(p: Goal): number {
    if (p.doing !== 'fly' || p.flight !== 'peek') return 0;
    const air0 = FLIGHT.on + FLIGHT.rise;
    const span = ACT_SECONDS.fly - FLIGHT.off - FLIGHT.down - air0;
    const k = (p.for - air0 - span * 0.32) / (span * 0.36);
    return k > 0 && k < 1 ? k : 0;
  }

  /** The cookie leaves his hand for yours. */
  function handOver() {
    giftFrom = rig.hand.getWorldPosition(new THREE.Vector3());
    giftT = 0;
    gift.visible = true;
  }

  function tossGift(dt: number) {
    if (!giftFrom) return;
    giftT += dt / GIFT_SECONDS;
    const you = ctx.player.pos;
    const k = Math.min(1, giftT);
    gift.position.set(giftFrom.x + (you.x - giftFrom.x) * k, giftFrom.y + (you.y + 1.1 - giftFrom.y) * k + Math.sin(k * Math.PI) * 0.45, giftFrom.z + (you.z - giftFrom.z) * k);
    gift.rotation.y += dt * 9;
    if (giftT >= 1) {
      gift.visible = false;
      giftFrom = null;
    }
  }

  // ---- The Floor Portal ---------------------------------------------------------------------------
  /** Stands the door in front of him, a little to one side so he's still in view, facing you; opens it, and takes you through to `floorId`. */
  function through(floorId: string) {
    const toYou = Math.atan2(ctx.player.pos.x - shown.x, ctx.player.pos.z - shown.z);
    const at = { x: shown.x + Math.sin(toYou) * 0.3 + Math.cos(toYou) * 1.15, y: 0, z: shown.z + Math.cos(toYou) * 0.3 - Math.sin(toYou) * 1.15 };
    door.show(at.x, at.z, Math.atan2(ctx.player.pos.x - at.x, ctx.player.pos.z - at.z));
    window.setTimeout(() => ctx.sound.cellDoor(at, true), DOOR_RISE * 1000);
    window.setTimeout(() => {
      door.hide();
      deps.switchFloor(floorId);
    }, (DOOR_RISE + DOOR_OPEN) * 1000 + 600);
  }

  // ---- The flight kit ---------------------------------------------------------------------------
  let flight: { until: number; hat: THREE.Group; effect: ReturnType<typeof ctx.player.effects.add>; floor: string } | null = null;
  let space = false;
  // Captured, before the office's own key handling, which keeps some keys to itself.
  // Not a space typed into the chat or another box.
  window.addEventListener('keydown', (e) => e.code === 'Space' && !isTyping(e) && (space = true), true);
  window.addEventListener('keyup', (e) => e.code === 'Space' && (space = false), true);
  window.addEventListener('blur', () => (space = false));

  function takeOff() {
    if (flight) return;
    const hat = copterHat();
    hat.position.y = 1.72;
    deps.me().root.add(hat);
    const effect = ctx.player.effects.add();
    effect.speed = 1.5;
    flight = { until: performance.now() + FLIGHT_SECONDS * 1000, hat, effect, floor: store.floor ?? '' };
    ctx.sound.copterTakeoff();
    toast(tr("Flight active"));
  }

  function land() {
    if (!flight) return;
    flight.hat.removeFromParent();
    ctx.player.effects.remove(flight.effect);
    flight = null;
  }

  ctx.ticks.add('steer', ({ dt, now: at }) => {
    if (!flight) return;
    const p = ctx.player;
    const blades = flight.hat.getObjectByName('blades');
    if (blades) blades.rotation.y += dt * 30;
    // Another floor, or out of the office: the copter's put away.
    if (flight.floor !== (store.floor ?? '') || !ctx.inOffice()) return land();
    const up = at < flight.until;
    if (!up && p.grounded) return land();
    // Held up against gravity: Space lifts you, letting go lets you down slowly.
    if (up && space && p.enabled) p.vy = RISE + GRAVITY * dt;
    else if (!p.grounded) p.vy = -SINK + GRAVITY * dt;
  });

  // ---- Using him -----------------------------------------------------------------------------------
  function pocket() {
    if (pocketOpen()) return;
    pocketSince = performance.now();
    openPocket({
      floors: () => store.floors.filter((f) => f.id !== store.floor && !f.cloning),
      door: (floorId) => through(floorId),
      copter: takeOff,
      closed: () => (pocketSince = 0),
    });
  }

  ctx.interactions.define('doraemon', {
    reach: 3.2,
    hint: () => {
      const doing = last;
      const note = doing === 'sleep' ? tr("Asleep") : doing === 'eat' ? tr("Eating a cookie") : '';
      return { k: `doraemon|${note}`, parts: [hintTitle(tr("Courier")), note ? aside(note) : '', key('E', tr("Open toolkit"))] };
    },
    use: onE(() => pocket()),
  });

  // Debug handle, for checking him from the console and in screenshots.
  const pin = (doing: Motion | null, heading = shown.heading) => void (pinned = doing ? { doing, heading, since: performance.now() } : null);
  const today = () => {
    const day = doraemonDay(floorSeed(store.floor ?? ''), ctx.world().nav);
    return { day, t: ((((Date.now() + offset) / 1000) % day.length) + day.length) % day.length };
  };
  /** The leg of his day he's on: the way he walks, and what he does at the end of it. */
  const leg = () => {
    const { day, t } = today();
    return [...day.legs].reverse().find((l) => l.start <= t);
  };
  /** Moves his clock on to `lead` seconds before he gets to the next place he does `act` (walking there). */
  const next = (act: DoraemonAct, lead = 4) => {
    const { day, t } = today();
    const legs = [...day.legs.filter((l) => l.start + l.walk - lead > t), ...day.legs].filter((l) => l.act === act);
    const leg = legs[0];
    if (!leg) return;
    offset += (leg.start + Math.max(0, leg.walk - lead) - t) * 1000;
  };
  (window as unknown as Record<string, unknown>).__doraemon = { rig, pocket, through, takeOff, land, now, shown, pin, next, leg, skip: (ms: number) => void (offset += ms), flying: () => !!flight };
}
