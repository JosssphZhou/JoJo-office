import { tr, trf } from '../../i18n';
import { visiting } from '../../shared/visitor';
import './ui.css';
import { JUKEBOX_TUNES, STREAM, checkStreamUrl, trackTitle, tuneById } from '../../../shared/jukebox';
import type { Net } from '../../net';
import { store } from '../../state';
import { h, openModal, toast } from '../../ui/dom';

/** The jukebox: what's on, the tunes to pick from, skip and stop, and a box for a stream. */
export function openJukebox(net: Net, openVolume: () => void) {
  const close = h('button.btn.close', { 'aria-label': tr("Close") }, '✕');
  const now = h('div.jb-now');
  const list = h('ul.svc-list');
  const url = h('input', { type: 'text', placeholder: 'https://…', 'aria-label': tr("Stream or audio file link"), spellcheck: 'false', autocomplete: 'off' }) as HTMLInputElement;
  const playUrl = h('button.btn.primary', { type: 'button' }, tr("📻 Play"));
  const volume = h('button.btn', { type: 'button' }, tr("🔈 Your volume"));
  const el = h(
    'div.modal.jukebox',
    { role: 'dialog', 'aria-label': tr("Jukebox") },
    h('header', {}, h('h2', {}, tr("🎵 Jukebox")), close),
    h(
      'div.body',
      {},
      now,
      h('label', { style: 'margin-top:16px' }, tr("Put on a tune")),
      list,
      // A visitor picks from the jukebox's own tunes: no address of theirs is played for everyone.
      ...(visiting() ? [] : [h('label', { style: 'margin-top:16px' }, tr("Or play a stream")), h('div.webhook', {}, url, playUrl)]),
    ),
    h('footer', {}, h('span.grow'), volume),
  );

  const button = (label: string, title: string, send: () => void, primary = false) => h(primary ? 'button.btn.primary' : 'button.btn', { type: 'button', title, onclick: send }, label);

  const render = () => {
    const j = store.jukebox;
    const stream = j.track === STREAM;
    now.replaceChildren(
      h('span.jb-disc', { class: j.on ? 'spin' : '' }, stream ? '📻' : '💿'),
      h(
        'div.svc-main',
        {},
        h('div.svc-title', {}, j.on ? trackTitle(j) : tr("The jukebox is off")),
        h('div.svc-meta', {}, j.on ? [stream ? tr("a stream") : tuneById(j.track)?.mood, j.by && trf("put on by {0}", j.by)].filter(Boolean).join('\u2003') : j.by ? `${j.by} turned it off` : ''),
      ),
      j.on ? button(tr("⏭️ Skip"), tr("On to the next tune"), () => net.send({ t: 'jukebox.skip' })) : button(tr("▶️ Play"), trf("Put {0} back on", trackTitle(j)), () => net.send({ t: 'jukebox.play' }), true),
      j.on ? button(tr("⏹️ Stop"), tr("Turn the jukebox off"), () => net.send({ t: 'jukebox.stop' })) : '',
    );
    list.replaceChildren(
      ...JUKEBOX_TUNES.map((t) => {
        const playing = j.on && j.track === t.id;
        const li = h(
          'li',
          { class: playing ? 'on' : '', tabindex: 0, role: 'button', 'aria-pressed': String(playing), title: playing ? tr("Playing now") : trf("Put on {0}", t.title) },
          h('span.jb-icon', {}, playing ? '🔊' : '🎵'),
          h('div.svc-main', {}, h('div.svc-title', {}, t.title), h('div.svc-meta', {}, t.mood)),
        );
        const pick = () => {
          if (!playing) net.send({ t: 'jukebox.play', track: t.id });
        };
        li.addEventListener('click', pick);
        li.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            pick();
          }
        });
        return li;
      }),
    );
  };

  const play = () => {
    const u = checkStreamUrl(url.value);
    if ('error' in u) {
      toast(u.error, 'warn');
      return url.focus();
    }
    net.send({ t: 'jukebox.play', url: u.url });
    url.value = '';
  };
  playUrl.addEventListener('click', play);
  url.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') play();
  });

  const modal = openModal(el, { doing: tr("🎵 at the jukebox"), onClose: store.on('jukebox', render) });
  close.addEventListener('click', () => modal.close());
  volume.addEventListener('click', () => {
    modal.close();
    openVolume();
  });
  render();
}
