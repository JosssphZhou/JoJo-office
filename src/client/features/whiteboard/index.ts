import { tr, trf } from '../../i18n';
/**
 * The whiteboard: it shows what everyone's drawn on it, and E draws on it with them. On a herdr floor
 * it shows the floor's Linear board instead, and E opens Linear (see features/linear); the drawing
 * board is still in the menu and the command palette. The boss's whiteboard upstairs shows the day's three things,
 * and E there opens them in Linear.
 */
import type { Ctx } from '../../core/context';
import { aside, hintTitle, key, onE } from '../../core/hint';
import { store } from '../../state';
import { visiting } from '../../shared/visitor';
import { clip } from '../../ui/dom';
import type { LinearWhiteboard } from '../linear';
import { mirrorWhiteboard, openWhiteboard } from './ui';

// The kinds of thing you can use that this defines (see InteractKinds in world/types.ts).
declare module '../../world/types' {
  interface InteractKinds {
    whiteboard: true;
    /** The boss's whiteboard upstairs, with the day's three things on it (features/linear/today.ts). */
    todayboard: true;
  }
}

export function installWhiteboard(ctx: Ctx, deps: { linear: LinearWhiteboard }) {
  const { linear } = deps;
  const { office } = ctx;
  // The whiteboard shows what everyone's drawn on it.
  // (not while the Linear board is up: it would draw over it)
  mirrorWhiteboard((drawing) => linear.showing() || office.whiteboard.show(drawing), office.whiteboard.fit.width, office.whiteboard.fit.height);
  ctx.interactions.define('whiteboard', {
    reach: 7,
    hint: () => {
      // A visitor's board is the demo's: it has no page to open, and nothing is drawn on it.
      if (visiting()) return { k: linear.summary(), parts: [hintTitle(tr("📋 Linear board")), aside(linear.summary())] };
      if (linear.showing()) return { k: linear.summary(), parts: [hintTitle(tr("📋 Linear board")), aside(linear.summary()), key('E', tr("Open Linear in a new tab"))] };
      const names = store.drawing.flatMap((id) => (id === store.you ? [] : (store.peers.get(id)?.name ?? []))).join(', ');
      return { k: names, parts: [hintTitle(tr("📝 Whiteboard")), names ? aside(trf("✏️ {0} drawing", clip(names, 40))) : '', key('E', names ? tr("Join in") : tr("Draw"))] };
    },
    use: onE(() => (visiting() ? undefined : linear.showing() ? linear.open() : openWhiteboard(ctx.net))),
  });
  ctx.interactions.define('todayboard', {
    reach: 7,
    hint: () => ({ k: linear.today.summary(), parts: [hintTitle(tr("📋 Linear board")), aside(linear.today.summary()), key('E', tr("Open Linear in a new tab"))] }),
    use: onE(() => linear.today.open()),
  });
}
