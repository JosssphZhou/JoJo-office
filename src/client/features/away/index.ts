import { tr, trf } from '../../i18n';
import type { Ctx } from '../../core/context';
import { aside, hintTitle, key, onE } from '../../core/hint';
import type { Puff } from '../../core/you';
import { store } from '../../state';
import { clip, toast } from '../../ui/dom';
import type { Person } from '../../world/character';
import { statusKey } from './beats';
import { AwayOutbox, backAt, isBoss, keepsLit } from './policy';
import { BossShow, type Figure } from './show';
import { openOutDialog } from './ui';
import { rideView } from './ride-view';

// The kinds of thing you can use that this defines (see InteractKinds in world/types.ts).
declare module '../../world/types' {
  interface InteractKinds {
    frontdoor: true;
    bike: true;
    /** The boss while they're away, or where they went: the hint bar says what they're doing. */
    awayboss: true;
  }
}

export interface AwayDeps {
  /** Everyone else on your floor, as you see them, by peer id (see features/peers). */
  remotes: ReadonlyMap<string, { person: Person }>;
  /** A puff of smoke off a cigarette (the stand-in's, see show.ts). */
  puff: Puff;
  /** Puts your cigarette out, if you're on a smoke break (features/smoke). */
  stopSmoking(): void;
}

/**
 * The boss stepping away from the computer, in the office: a smoke on the balcony (the smoke break's own
 * `act`, which the office reads), out the front door for an hour, half a day or a ride, or off on the
 * bike in the garage. While they're away everyone on the floor sees it acted out (see show.ts): out of
 * the door with a sign hung by it, off on the bike, smoking at the railing, asleep at the desk
 * when the office finds them gone quiet; and back again. Anything they do on their page says they're
 * back. Nothing of it is there while the office doesn't keep track of the boss (`store.away` null): no
 * way out at the door, no bike, and the smoke break as it always was.
 */
export function installAway(ctx: Ctx, deps: AwayDeps) {
  const scene = ctx.office.away;
  const outbox = new AwayOutbox((m) => ctx.net.send(m));
  const myName = () => store.peers.get(store.you)?.name ?? store.profile.name;
  /** Whether you're the boss, on an office that keeps track of them. */
  const mine = () => isBoss(store.away, myName());
  const state = () => store.away?.status.state ?? 'here';

  // ---- Acting it out: the boss's figure, as everyone on the floor sees it --------------------------
  /** The boss's own figure on your floor: a peer's, or yours on the boss's page. */
  function figure(): Figure | null {
    const a = store.away;
    if (!a) return null;
    if (mine()) return { person: ctx.me, mine: true };
    for (const [id, r] of deps.remotes) if (isBoss(a, store.peers.get(id)?.name)) return { person: r.person, mine: false };
    return null;
  }
  const show = new BossShow({
    scene: ctx.scene,
    street: scene,
    puff: deps.puff,
    figure,
    dress: () => {
      if (mine()) return { name: myName(), color: store.profile.color, look: store.profile.look };
      const a = store.away;
      for (const p of store.peers.values()) if (a && isBoss(a, p.name)) return { name: p.name, color: p.color, look: p.look };
      return null;
    },
    streetY: () => scene.bikeSpot.y ?? 0,
    stopSmoking: deps.stopSmoking,
  });
  rideView(ctx, show, mine);
  ctx.usables.add({ usable: () => [show.spot], pickable: () => show.actor.person.root });
  show.actor.person.root.userData.interact = show.spot;
  ctx.interactions.define('awayboss', {
    reach: 2.5,
    hint: () => {
      const a = store.away;
      const word = statusKey(show.rest);
      const name = clip(a?.name ?? '', 20);
      return { k: `awayboss|${name}|${show.rest}`, parts: word ? [hintTitle(name), aside(tr(word))] : [hintTitle(name)] };
    },
    use: () => {},
  });
  // Each frame once everyone's figure has had its update (features/peers, and yours in core/loop.ts).
  ctx.ticks.add('others', ({ dt, t }) => show.tick(dt, t));

  /** An away message that's about to land: a change as it happens, to act out (anything else, the floor you came in on, just shows how things are). */
  let live = false;
  ctx.messages.on('away', () => void (live = true), 'before');

  /** What the scene last showed, to do nothing when nothing changed. */
  let shown = '';
  function apply() {
    const a = store.away;
    const boss = mine();
    const back = a?.status.until ? trf("Back about {0}", backAt(a.status.until)) : '';
    outbox.saw(a, performance.now());
    const was = live;
    live = false;
    const confirmed = was ? outbox.confirmed(a, myName(), performance.now()) : null;
    if (confirmed) toast(confirmed === 'ride' ? tr("Off for a ride") : tr("You're out"));
    const now = `${!!a}|${boss}|${state()}|${back}`;
    if (now === shown) return;
    shown = now;
    scene.setOn(!!a, boss);
    scene.show(state(), back);
    if (state() !== show.rest || !was) show.change(state(), was);
    ctx.hint.invalidate();
  }
  store.on('away', apply);
  // Who you are comes with the welcome, and a new name can make you the boss or not.
  store.on('peers', apply);

  // ---- Back: anything the boss does on their page while away -------------------------------------
  const touched = () => outbox.touch(store.away, myName(), performance.now());
  window.addEventListener('keydown', (e) => !e.repeat && touched(), true);
  window.addEventListener('pointerdown', touched, true);
  ctx.ticks.add('moved', () => {
    if (!ctx.player.moving) return;
    // Walking off is the end of a smoke: the cigarette put away (which the office takes as back) and
    // your own figure walking at once, not after the stand-in has stubbed it out at the railing.
    if (mine() && state() === 'smoke') {
      show.walkOff();
      deps.stopSmoking();
    }
    touched();
  });

  // ---- The ways out ------------------------------------------------------------------------------
  ctx.interactions.define('frontdoor', {
    reach: 3,
    hint: () => ({ k: 'frontdoor', parts: [hintTitle(tr("Front door")), key('E', tr("Go out"))] }),
    use: onE(() => {
      if (!outbox.doorOpens(store.away, myName())) return;
      openOutDialog((pick) => {
        outbox.out(store.away, myName(), pick);
      });
    }),
  });
  ctx.interactions.define('bike', {
    reach: 3,
    hint: () =>
      mine()
        ? { k: 'bike|me', parts: [hintTitle(tr("Bike")), key('E', tr("Ride out"))] }
        : { k: `bike|${store.away?.name}`, parts: [hintTitle(trf("{0}'s bike", clip(store.away?.name ?? '', 20)))] },
    use: onE(() => {
      outbox.ride(store.away, myName());
    }),
  });

  return {
    /** Whether your cigarette stays lit past its usual end: you're the boss, out on a smoke break the office knows about. */
    keepLit: () => keepsLit(store.away, myName()),
    /** Where the boss's stand-in is walking, for the doors to open (core/loop.ts). */
    walkers: () => show.walkers(),
    /** Whether your own figure is kept out of sight (you're the boss, and away): it doesn't open doors either. */
    hidesMe: () => mine() && show.hides,
    /** What's being acted out, for a look from outside (the evidence scripts, through window.__office). */
    show,
  };
}
