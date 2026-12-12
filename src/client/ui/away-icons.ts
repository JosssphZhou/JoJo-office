import type { PeerInfo } from '../../shared/protocol';
import type { AwayState } from '../../shared/away';
import { tr, trf, getLanguage } from '../i18n';
import { store } from '../state';
import { h } from './dom';
import { displayName } from './people-rows';
import { icon, type IconName } from './kit';
import { tooltip } from './kit/tooltip';
import './away-icons.css';

const GLYPHS: Record<Exclude<AwayState, 'here'>, IconName> = {
  smoke: 'cigarette', out: 'door-open', ride: 'bike', idle: 'moon',
};

function statusIcon(name: string): HTMLElement | null {
  const a = store.away;
  if (!a || name.trim() !== a.name.trim() || a.status.state === 'here') return null;
  const state = a.status.state;
  let label = state === 'smoke' ? tr('Smoking') : state === 'out' ? tr('Going out') : state === 'ride' ? tr('Ride') : tr('Away from the computer');
  if (state === 'out' && a.status.until != null) {
    const time = new Date(a.status.until).toLocaleTimeString(getLanguage(), { hour: '2-digit', minute: '2-digit', hour12: false });
    label = trf('Going out, back about {0}', time);
  }
  const el = tooltip(icon(GLYPHS[state], { size: 18 }), label);
  el.classList.add('away-icon');
  el.dataset.state = state;
  return el;
}

/** A peer's name and optional status. The empty slot leaves no gap when the feature is off. */
export function peerName(peer: Pick<PeerInfo, 'id' | 'name'>): HTMLElement {
  const shown = displayName(peer.name);
  return h('span.peer-name', {}, h('span.peer-name-text', { title: shown }, shown),
    h('span.peer-away', { 'data-away-peer': peer.id }, statusIcon(peer.name)));
}

// Update only the icon slot: names, speaking state and row click handlers stay in place.
store.on('away', () => {
  for (const slot of document.querySelectorAll<HTMLElement>('[data-away-peer]')) {
    const peer = store.peers.get(slot.dataset.awayPeer!);
    const glyph = peer ? statusIcon(peer.name) : null;
    slot.replaceChildren(...(glyph ? [glyph] : []));
  }
});
