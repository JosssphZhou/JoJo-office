import { tr, trf } from '../i18n';
import { ROOF, ROOF_NAME } from '../../shared/rooftop';
import { store } from '../state';
import type { Voice } from '../voice';
import './side.css';
import { $, h } from './dom';
import { icon } from './kit';
import { withoutEmoji } from './plain';
import { whereabouts } from './whereabouts';
import { peerName } from './away-icons';
import { grantSwitch } from '../features/visitor-rules/grant';
import { displayName, peopleRows } from './people-rows';

/** What the people list last showed, so it's only drawn again when something in it changed. */
let peopleKey = '';

/** The people list in the sidebar. Click yourself to change your character, or anyone else to walk over to them. */
export function renderPeople(voice: Voice, onEditProfile: () => void, onWalkTo: (id: string) => void, force = true) {
  // One row a person: their tabs and devices are merged into it (see people-rows.ts).
  const rows = peopleRows(store.peers.values(), store.you, (p) => store.onMyFloor(p));
  const peers = rows.map((r) => r.peer);
  // What each of them is up to changes as they walk about (onto the balcony, up the stairs).
  const doing = peers.map((p) => (p.id === store.you ? undefined : whereabouts(p, store.carOf(p.id))));
  const key = rows.map((r, i) => `${r.peer.id}|${r.ids.length}|${doing[i] ?? ''}`).join('\n');
  if (!force && key === peopleKey) return;
  peopleKey = key;
  const ul = $('people');
  ul.replaceChildren();
  peers.forEach((p, i) => {
    const you = p.id === store.you;
    const name = displayName(p.name);
    const more = rows[i].ids.length;
    const mic = !p.voice ? null : icon(p.muted ? 'mic-off' : 'mic', { size: 14 });
    const sub = doing[i] && withoutEmoji(doing[i]!);
    const li = h(
      'li',
      { 'data-peer': p.id, 'data-peers': rows[i].ids.join(' '), class: p.lite && !you ? undefined : 'walk', title: you ? tr("Change your character") : p.lite ? trf("{0} is on the 2D view", name) : `${store.onMyFloor(p) ? tr("Walk over to") : tr("Take the elevator to")} ${name}${sub ? ` (${sub})` : ''}` },
      h('span.dot', { style: `background:${p.color}` }),
      h('span.name', {}, peerName(p), sub ? h('span.sub', {}, sub) : null),
      more > 1 ? h('span.devices', { title: trf("Connected from {0} tabs or devices", more) }, `×${more}`) : null,
      p.account ? h('span.acct', { title: trf("Signed in with {0} own account", you ? 'your' : 'their') }, icon('check', { size: 12 })) : null,
      grantSwitch(p),
      you ? h('span.you', {}, tr(" (you)").trim()) : null,
      // Somewhere else in the building: which floor.
      !you && !store.onMyFloor(p)
        ? p.floor === ROOF
          ? h('span.where', { title: tr("Up on the roof") }, icon('martini', { size: 12 }), tr(ROOF_NAME))
          : h('span.where', { title: tr("On another floor") }, icon('arrow-up-down', { size: 12 }), store.floors.find((f) => f.id === p.floor)?.name ?? 'lobby')
        : null,
      p.sharing ? h('span.sharing', { title: tr("Sharing screen") }, icon('monitor', { size: 14 })) : null,
      h('span.mic', {}, mic),
    );
    li.addEventListener('click', () => (you ? onEditProfile() : onWalkTo(p.id)));
    ul.append(li);
  });
  $('people-count').textContent = String(rows.length);
  void voice;
}

export function updateSpeaking(voice: Voice) {
  // A merged row speaks when any of its connections does.
  for (const li of document.querySelectorAll<HTMLElement>('#people li[data-peer]')) {
    const lvl = Math.max(...(li.dataset.peers ?? li.dataset.peer!).split(' ').map((id) => voice.levelOf(id)));
    li.classList.toggle('speaking', lvl > 0.04);
  }
}
