import { tr, trf } from '../../i18n';
/**
 * The herald (the castle's Hand of the King): E at him, or K from the throne, sends out a new worker,
 * hired at the first free seat at the tables and running off there from beside him.
 */
import { officeFull } from '../../../shared/machine';
import { pressureNote } from '../../shared/pressure';
import type { Ctx } from '../../core/context';
import { aside, hintTitle, key, onE } from '../../core/hint';
import type { Parts } from '../../core/parts';
import { observerFloor, repoChoices } from '../../shared/hiring';
import { store } from '../../state';
import { CASTLE_FLOOR } from '../../../shared/castle';
import { h, toast } from '../../ui/dom';
import { openPrompt } from '../../ui/prompt';
import { hiringPaused } from '../../ui/usage';

// The kinds of thing you can use that this defines (see InteractKinds in world/types.ts).
declare module '../../world/types' {
  interface InteractKinds {
    herald: true;
  }
}

/** Registers K (the herald, from the throne). */
export function installHerald(ctx: Ctx, parts: Pick<Parts, 'place' | 'you' | 'actions' | 'views' | 'castle'>) {
  const { plan } = ctx;

  // On the throne: the herald beside you, whoever's in line.
  ctx.keys.bind({
    code: 'KeyK',
    when: () => parts.place.onThrone() && !!ctx.world().herald,
    run: () => {
      parts.you.reach();
      // Down in the castle he's the main conversation (features/castle).
      if (store.floor === CASTLE_FLOOR) return parts.castle.hand.use();
      hireFromHerald();
    },
  });
  /**
   * E at the herald (the castle's Hand of the King): what should a new worker do? It's hired at the
   * first free seat at the tables, and runs off there from beside him (see cameFrom).
   */
  function hireFromHerald() {
    const { actions, views } = parts;
    const h = plan().herald;
    // Watching herdr, nobody is hired here: a pane opened in herdr takes a seat by itself.
    if (!h || observerFloor() || actions.officeIsFull()) return;
    if (!actions.firstFreeSeat()) return toast(trf("{0}: every seat at the tables is taken", tr(h.name)), 'warn');
    openPrompt({
      title: trf("{0} {1}: send out a worker", plan().icon, tr(h.name)),
      warning: pressureNote(store.machine),
      placeholder: tr(h.ask),
      submitLabel: tr(h.button),
      allowEmpty: true,
      providerOption: true,
      worktreeOption: !!store.project?.branch,
      repoOptions: repoChoices(),
      onSubmit: (text, o) => {
        // Whichever seat is free now (someone may have sat down while you were thinking).
        const deskId = views.heraldSeat();
        if (!deskId) return toast(tr("Every seat at the tables is taken now"), 'warn');
        views.heraldHires.set(deskId, { floor: store.floor, at: performance.now() });
        actions.hire(deskId, text || undefined, o.worktree, o.provider, o.model, o.effort, undefined, o.repos, 'herald');
      },
    });
  }

  ctx.interactions.define('herald', {
    reach: 5,
    hint: () => {
      if (store.floor === CASTLE_FLOOR) return parts.castle.hand.hint();
      const hd = plan().herald;
      if (observerFloor()) return { k: `${hd?.name}|herdr`, parts: [hintTitle(`${plan().icon} ${tr(hd?.name ?? "Herald")}`), aside(tr("Observing"))] };
      const full = !parts.actions.firstFreeSeat();
      const m = store.machine;
      const why = full ? tr("every seat is taken") : officeFull(m) ? trf("🚫 Office full · {0} of {1} workers", m.workers, m.limit) : hiringPaused() ? tr("Budget spent") : '';
      return { k: `${hd?.name}|${why}`, parts: [hintTitle(`${plan().icon} ${tr(hd?.name ?? "Herald")}`), why ? h('span.cost', {}, why) : aside(tr(hd?.says ?? '')), why ? '' : key('E', tr("Send out a new worker"))] };
    },
    use: onE(() => (store.floor === CASTLE_FLOOR ? parts.castle.hand.use() : hireFromHerald())),
  });
}
