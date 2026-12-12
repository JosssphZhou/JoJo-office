import type { Ctx } from '../../core/context';
import { tr } from '../../i18n';
import { store } from '../../state';
import { closeAllModals, h } from '../../ui/dom';
import type { RoomSession } from './api';

/** A lost connection also loses the permission lease: never leave an old terminal on screen. */
export function roomPrivacy(ctx: Ctx) {
  let concealed = false;
  let hadAccess = false;
  let welcomed = false;
  const curtain = h('div.room-privacy', { role: 'status' }, tr('Reconnecting…'));
  function clearWork() {
    closeAllModals();
    store.screens.clear();
    store.workers.clear();
    store.emit('screens');
    store.emit('workers');
    store.emit('floor');
  }
  function conceal() {
    if (concealed) return;
    concealed = true;
    // Hide the scene before modal disposal or the next animation frame can reveal cached laptop textures.
    document.getElementById('app')!.style.visibility = 'hidden';
    document.body.append(curtain);
    clearWork();
  }
  ctx.net.onStatus(up => { if (!up) { welcomed = false; conceal(); } });
  ctx.messages.on('welcome', () => { welcomed = true; });
  ctx.messages.on('live.closed', () => { closeAllModals(); });
  return {
    failed: conceal,
    session(next: RoomSession) {
      if (hadAccess && !next.publisherOnline) clearWork();
      if (hadAccess && !next.canReadWork) conceal();
      hadAccess = next.canReadWork && next.publisherOnline;
      // Rebuild from an authenticated, freshly redacted welcome instead of revealing the old scene.
      if (concealed && welcomed && ctx.net.up) location.reload();
    },
  };
}
