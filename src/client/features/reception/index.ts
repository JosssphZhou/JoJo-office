import { tr } from '../../i18n';
/**
 * The lobby's reception desk (world.ts, shared/reception.ts): E at the bell rings it for the whole floor, E at the
 * guestbook writes a line that goes up on the board behind the desk. It stands in the real office's lobby only,
 * not on other floors and not in the visitor office (which has no guestbook); LAN visitors use it too.
 */
import { RECEPTION_FLOOR } from '../../../shared/reception';
import type { Ctx } from '../../core/context';
import { hintTitle, key, onE } from '../../core/hint';
import { store } from '../../state';
import { visiting } from '../../shared/visitor';
import { openGuestbook } from './ui';

// The kinds of thing you can use that this defines (see InteractKinds in world/types.ts).
declare module '../../world/types' {
  interface InteractKinds {
    bell: true;
    guestbook: true;
  }
}

export function installReception(ctx: Ctx) {
  const desk = ctx.office.reception;

  ctx.interactions.define('bell', {
    reach: 3,
    hint: () => ({ k: '', parts: [hintTitle(tr("Service bell")), key('E', tr("Ring"))] }),
    // The ding and the shake come when the office says it rang (reception.rang), the same moment for everyone.
    use: onE(() => ctx.net.send({ t: 'reception.ring' })),
  });
  ctx.interactions.define('guestbook', {
    reach: 3,
    hint: () => ({ k: '', parts: [hintTitle(tr("Guestbook")), key('E', tr("Leave a message"))] }),
    use: onE(() => openGuestbook((text) => ctx.net.send({ t: 'reception.sign', text }))),
  });

  /** In the lobby of the real office it stands; on every other floor, and in the visitor office, it's put away. */
  let shown: boolean | undefined;
  const update = () => {
    const on = store.floor === RECEPTION_FLOOR && !visiting();
    if (on === shown) return;
    shown = on;
    desk.setShown(on);
  };
  update();
  ctx.ticks.add('world', update);

  ctx.messages.on('reception.rang', () => {
    if (!shown) return;
    desk.ring();
    ctx.sound.bell();
  });
  desk.showNotes(store.guestNotes);
  store.on('guestNotes', () => desk.showNotes(store.guestNotes));
}
