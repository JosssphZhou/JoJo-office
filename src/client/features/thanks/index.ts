import { tr } from '../../i18n';
/** The thanks wall in the lobby's lounge: the projects the office is built on, and E for the window with their pages. */
import { THANKS_FLOOR } from '../../../shared/thanks';
import type { Ctx } from '../../core/context';
import { hintTitle, key, onE } from '../../core/hint';
import { store } from '../../state';
import { openThanks } from './ui';

// The kinds of thing you can use that this defines (see InteractKinds in world/types.ts).
declare module '../../world/types' {
  interface InteractKinds {
    thanks: true;
  }
}

export function installThanks(ctx: Ctx) {
  const wall = ctx.office.thanksWall;

  ctx.interactions.define('thanks', {
    reach: 3.5,
    hint: () => ({ k: '', parts: [hintTitle(tr("Thanks wall")), key('E', tr("View"))] }),
    use: onE(() => openThanks()),
  });

  /** It hangs in the lobby only: on every other floor it is hidden and can't be used. */
  let shown: boolean | undefined;
  const setShown = (on: boolean) => {
    if (on === shown) return;
    shown = on;
    wall.group.visible = on;
    wall.interactable.off = !on;
  };
  setShown(store.floor === THANKS_FLOOR);
  ctx.ticks.add('world', () => setShown(store.floor === THANKS_FLOOR));
}
