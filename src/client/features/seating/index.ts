import { tr, trf } from '../../i18n';
/**
 * Sitting down: on a chair, a stool, the couch, the throne. Sitting there already, E gets you up, or
 * does what the seat's for (the TV from the couch, Minesweeper or the boss's herdr from the boss's chair, the bar's menu, the lobby's dice).
 */
import { seatPlace, type SeatDef, type SeatPlace } from '../../../shared/layout';
import type { Ctx } from '../../core/context';
import { aside, hintTitle, key, onE } from '../../core/hint';
import { store } from '../../state';
import { visiting } from '../../shared/visitor';
import type { Arcade } from '../arcade/ui';
import { toast } from '../../ui/dom';
import type { Interactable } from '../../world/types';

// The kinds of thing you can use that this defines (see InteractKinds in world/types.ts).
declare module '../../world/types' {
  interface InteractKinds {
    seat: true;
  }
}

export interface SeatingDeps {
  /** The screens shared on this floor, by who's sharing them (see features/voice). */
  shares(): [string, MediaStream][];
  /** What E does on the couch facing the TV, in a word for the hint bar, and doing it: watch what's on it, the film, or share your screen (see features/tv). */
  tv(): { label: string; run(): void };
  /** The boss's monitor (see features/arcade). */
  arcade: Arcade;
  /** The keys of the boss's computer besides the chair's E, for the hint bar at the boss's chair: H for its herdr while you stand there, and J (see features/bossoffice). */
  gameKeys(): ReturnType<typeof key>[];
  /** Whether the boss's chair's E plays Minesweeper: not while the boss's computer has Balatro alone (see features/bossoffice). */
  minesweeper(): boolean;
  /**
   * What opens the boss's herdr from the boss's chair, where this page may (see features/bossoffice), else null. In third
   * person the chair is all you ever stand at by the desk: standing there H opens it (its E sits you down), sat in it E does.
   */
  herdr(): (() => void) | null;
  /** The bar's menu (see features/bar). */
  showBar(): void;
  /** Throws the dice at the lobby's dice table (see features/dice). */
  rollDice(): void;
  /** What you can use where you are, and what's in the way of looking at it (see usable in input/pointer.ts). */
  usable(): (readonly Interactable[])[];
}

export function installSeating(ctx: Ctx, deps: SeatingDeps) {
  /** The free place on a seat nearest you, or null when everyone else on your floor has taken them all. */
  function freePlace(seat: SeatDef): SeatPlace | null {
    const taken = new Set<string>();
    for (const p of store.peers.values()) if (p.seat && p.id !== store.you && store.onMyFloor(p)) taken.add(p.seat);
    let best: SeatPlace | null = null;
    let bestD = Infinity;
    const player = ctx.player;
    for (let i = 0; i < seat.places.length; i++) {
      const place = seatPlace(seat, i);
      const d = Math.hypot(place.x - player.pos.x, place.z - player.pos.z);
      if (!taken.has(place.key) && d < bestD) {
        best = place;
        bestD = d;
      }
    }
    return best;
  }

  /** Someone else's screen is up on the TV. */
  function tvShowing(): boolean {
    return deps.shares().some(([who]) => who !== tr('You'));
  }

  /** On the couch the TV is what E is for, as at the TV itself: watch it, its film, or share your screen on it (not in the visitor office, which shares none). */
  const tvSeat = (seat: SeatDef): boolean => !!seat.tv && !visiting();

  /** E at a seat: sit down on it. Sitting there already, get up, or on the couch facing the TV, use it. */
  function useSeat(seatId: string) {
    const seat = ctx.plan().seatingById.get(seatId);
    if (!seat) return;
    const player = ctx.player;
    if (player.seat?.seatId === seatId) {
      const herdr = seat.game ? deps.herdr() : null;
      if (tvSeat(seat)) deps.tv().run();
      else if (seat.game && deps.minesweeper()) deps.arcade.play();
      else if (herdr) herdr();
      else if (seat.bar) deps.showBar();
      else if (seat.dice) deps.rollDice();
      else standUp();
      return;
    }
    const place = freePlace(seat);
    if (!place) {
      toast(trf("No room on that {0} right now", tr(seat.label)), 'warn');
      return;
    }
    player.sit(place);
    ctx.me.sit(place.hips);
    ctx.net.send({ t: 'sit', seat: place.key });
    // The couch in front of the TV is where you watch whoever's sharing.
    if (seat.tv && tvShowing()) deps.tv().run();
  }

  function standUp() {
    ctx.player.stand();
    gotUp();
  }
  ctx.messages.on('sit.refused', (msg) => {
    // Somebody on the floor got there first: back on your feet, next to them.
    if (ctx.player.seat?.key === msg.seat) {
      ctx.player.stand();
      // On your feet as far as everyone's concerned (the office still has you where you sat before).
      gotUp();
      toast(trf('{0} got there first', msg.by), 'warn');
    }
  });

  /** On your feet again, by E or by walking off. */
  function gotUp() {
    ctx.me.sit(null);
    ctx.net.send({ t: 'sit' });
  }
  ctx.player.onStand = gotUp;

  /** What you're sitting on, so it's what E is about unless you're looking at something else. */
  function mySeat(): Interactable | null {
    const id = ctx.player.seat?.seatId;
    return (id && deps.usable()[0].find((it) => it.kind === 'seat' && it.seatId === id)) || null;
  }

  ctx.interactions.define('seat', {
    reach: 3,
    hint: (it) => {
      const seat = ctx.plan().seatingById.get(it.seatId ?? '');
      if (!seat) return { k: '', parts: [] };
      if (ctx.player.seat?.seatId === seat.id) {
        const tv = tvSeat(seat) ? deps.tv().label : '';
        const mines = !!seat.game && deps.minesweeper();
        const herdr = !!seat.game && !mines && !!deps.herdr();
        const use = tv || (mines ? tr("Play Minesweeper") : herdr ? 'herdr' : seat.bar ? tr("Order a drink") : seat.dice ? tr('Throw the dice') : '');
        const more = seat.game ? deps.gameKeys() : [];
        return { k: `${seat.id}|sitting|${tv}|${mines}|${herdr}|${more.length}`, parts: [hintTitle(tr(seat.label)), aside(tr("sitting")), ...(use ? [key('E', use), ...more, key('W A S D', tr("Get up"))] : [...more, key('E', tr("Get up"))])] };
      }
      const full = !freePlace(seat);
      // Standing at the boss's chair is standing at the boss's computer too, so its keys come first.
      const more = seat.game ? deps.gameKeys() : [];
      return { k: `${seat.id}|${full}|${more.length}`, parts: [hintTitle(tr(seat.label)), seat.game && deps.minesweeper() ? aside(tr("💣 Minesweeper on the monitor")) : '', ...more, full ? aside(tr("no room")) : key('E', tr("Sit down"))] };
    },
    use: onE((it) => {
      if (it.seatId) useSeat(it.seatId);
    }),
  });

  return { freePlace, standUp, mySeat };
}
