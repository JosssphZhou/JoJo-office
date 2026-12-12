import { installGuardGreeting } from './greeting';
/**
 * What a visitor may not do, as the page shows it (the server decides, see shared/visitor-rules.ts):
 * Security at the foot of the stairs up to the boss's office, which a visitor is stopped at or put
 * back from (visitor.blocked); a visitor who asks for a terminal walked out to the elevator by a
 * guard, seen by everyone on the floor (guard.escort, see escort.ts); and, in the people list, the
 * boss's switch to let a visitor look at the terminals (grant.ts).
 */
import { ELEVATOR, ELEVATOR_FRONT, FLOOR, STAIRS, inWing } from '../../../shared/layout';
import type { Pt } from '../../../shared/nav';
import type { Ctx } from '../../core/context';
import type { Parts } from '../../core/parts';
import { visiting } from '../../shared/visitor';
import { store } from '../../state';
import { closeAllModals, h, modalOpen } from '../../ui/dom';
import { wrap } from '../workers/sendoff';
import { Escorts, type EscortHost } from './escort';
import { setGrantSender } from './grant';
import { securityGuard, type StairGuard } from './world';
import './ui.css';

/** How far round from behind you the camera looks on while you're walked out (third person). */
const ESCORT_SIDE = 1.05;

export type VisitorRulesParts = Pick<Parts, 'worlds' | 'place' | 'travel' | 'walking' | 'peers'>;

export function installVisitorRules(ctx: Ctx, parts: VisitorRulesParts) {
  installGuardGreeting(ctx);
  const { player } = ctx;
  const { inOffice } = parts.worlds;
  /** On the office's own floor (not up on the roof, nor on a map of its own). */
  const onFloor = () => inOffice() && !ctx.upTop();
  const stairGuard = (): StairGuard | null => (onFloor() ? ctx.office.stairGuard : null);
  /** Indoors on the office floor, where its map can find a way. */
  const walkable = ([x, z]: Pt) => (x > FLOOR.minX && x < FLOOR.maxX && z > FLOOR.minZ && z < FLOOR.maxZ) || inWing(x, z, parts.worlds.officeWing());

  // While you're walked out, a pane over the page takes the clicks meant for its buttons.
  const shield = h('div.escort-shield', { 'aria-hidden': 'true' });

  /** The view from behind you before you're walked out, given back after. */
  let view: { dist: number; pitch: number } | null = null;
  /**
   * Holds you while you're walked out: where the escort has you. From behind your eyes in first person;
   * in third, from your side, high enough to see the guard at your shoulder; at the elevator, round to
   * look straight in through its doors (from the side, the shaft's walls would pull it inside the car).
   */
  const rig = (dt: number) => {
    const m = escorts.mine();
    if (!m) return;
    player.pos.set(m.at.x, m.at.y, m.at.z);
    player.facing = m.at.rotY;
    player.moving = m.moving;
    const atDoors = onFloor() && m.at.z < ELEVATOR_FRONT + 3 && Math.abs(m.at.x - ELEVATOR.x) < 2.5;
    const yaw = player.view === 'first' ? m.at.rotY - Math.PI : m.aboard || atDoors ? 0 : m.at.rotY - Math.PI + ESCORT_SIDE;
    player.camYaw += wrap(yaw - player.camYaw) * Math.min(1, dt * (atDoors ? 6 : 3));
  };

  const host: EscortHost = {
    isMe: (id) => id === store.you,
    whereIs(id) {
      if (!store.floor) return null;
      if (id === store.you) {
        const at = player.standingSpot() ?? player.pos;
        return { x: at.x, y: at.y, z: at.z, rotY: player.facing };
      }
      const p = store.peers.get(id);
      if (!p || !store.onMyFloor(p) || p.lite) return null;
      const seen = parts.peers.remotes.get(id)?.person.root;
      return seen ? { x: seen.position.x, y: seen.position.y, z: seen.position.z, rotY: seen.rotation.y } : { x: p.x, y: p.y, z: p.z, rotY: p.rotY };
    },
    route(from, to) {
      if (!onFloor() || !walkable(from) || !walkable(to)) return null;
      return ctx.world().nav.route(from, to);
    },
    hasElevator: onFloor,
    posted: stairGuard,
    callOut: securityGuard,
    parent: () => (onFloor() ? ctx.office.group : ctx.scene),
    doors: (open) => parts.travel.lift()?.setOpen(open),
    lock() {
      closeAllModals();
      ctx.activities.stopAll('taken');
      parts.walking.stopWalkingTo();
      // On your feet (out of your seat, or the car) where you stand.
      const at = player.standingSpot() ?? player.pos;
      parts.place.placeAt({ x: at.x, y: at.y, z: at.z, rotY: player.facing });
      player.enabled = false;
      player.clearKeys();
      player.rig = rig;
      view = { dist: player.camDist, pitch: player.camPitch };
      player.camDist = Math.max(player.camDist, 7);
      player.camPitch = 0.6;
      document.body.append(shield);
    },
    release(inLobby) {
      if (player.rig === rig) player.rig = null;
      shield.remove();
      ctx.hint.invalidate();
      if (view) {
        player.camDist = view.dist;
        player.camPitch = view.pitch;
        view = null;
      }
      player.moving = false;
      player.enabled = !modalOpen();
      if (inLobby) return;
      // Still on this floor (you were walked out of the lobby): back in its car, the doors opening.
      parts.place.placeInCar();
      setTimeout(() => parts.travel.lift()?.setOpen(true), 450);
    },
    show(id, at, moving) {
      const p = store.peers.get(id);
      if (!p) return;
      Object.assign(p, { x: at.x, y: at.y, z: at.z, rotY: at.rotY, moving });
      delete p.seat;
    },
  };
  const escorts = new Escorts(host);

  ctx.messages.on('guard.escort', (m) => (m.phase === 'start' ? escorts.start(m.visitor, performance.now()) : escorts.done(m.visitor)));
  // Arriving on another floor (the office put you in the lobby): the arrival places you, not the escort.
  ctx.messages.on('floor.enter', () => escorts.arrived(), 'before');
  // Back after a reconnect: whatever was under way, the office has forgotten.
  ctx.messages.on('welcome', () => escorts.clear(), 'before');

  // Past the foot of the stairs after all: back outside them, facing the room, and the guard turns to you.
  ctx.messages.on('visitor.blocked', (m) => {
    const [x, y, z] = m.at;
    // Where the office says, or the nearest spot out from the stairs with room to stand (not in the guard).
    let free = x;
    for (let i = 0; i < 8 && !player.fits(free, z, y); i++) free -= 0.25;
    parts.walking.stopWalkingTo();
    parts.place.placeAt({ x: free, y, z, rotY: Math.atan2(free - STAIRS.fromX, z - (STAIRS.minZ + STAIRS.maxZ) / 2) });
    stairGuard()?.warn(free, z, performance.now());
  });

  // While you're walked out, no key does anything, and the hint bar offers nothing.
  ctx.keys.add('guard', () => escorts.locked);
  ctx.activities.add({
    id: 'escort',
    active: () => escorts.locked,
    // Nothing you start stops it: only the office ends it.
    stop: () => {},
    hint: (el) => el.classList.add('hidden'),
  });

  // Walked along, you're on your feet, not in the air (the rig has you, not your legs).
  ctx.ticks.add('moved', () => {
    if (escorts.locked) player.grounded = true;
  });

  ctx.ticks.add('steer', ({ dt, t, now }) => {
    escorts.update(dt, t, now);
    // Nothing gives you the controls back meanwhile (a window closing, say).
    if (escorts.locked) player.enabled = false;
    // A visitor goes no further than the foot of the stairs (the office says who is one), and walking
    // up to it, the guard turns to them, hand up.
    const g = stairGuard();
    const visitor = visiting() || store.me.visitor === true;
    g?.setBarrier(visitor);
    if (!visitor || !g || g.away) return;
    const near = (x: number, y: number, z: number) => Math.abs(y) < 0.5 && g.atBarrier(x, z);
    if (near(player.pos.x, player.pos.y, player.pos.z)) g.warn(player.pos.x, player.pos.z, now);
    else for (const r of parts.peers.remotes.values()) if (near(r.target.x, r.target.y, r.target.z)) g.warn(r.target.x, r.target.z, now);
  });

  setGrantSender((m) => ctx.net.send(m));
}
