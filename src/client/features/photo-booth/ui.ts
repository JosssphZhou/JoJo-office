import { photoUrl, type PhotoInfo } from '../../../shared/photo-booth';
import { tr } from '../../i18n';
import { h, openModal, type Modal } from '../../ui/dom';
import { icon } from '../../ui/kit';
import './ui.css';

// What the photo booth puts on the screen: the countdown and the flash for whoever is standing in the booth (they're
// in the picture), and the wall of photos' window, the newest big with all six along the bottom to pick from.

const pad = (n: number) => String(n).padStart(2, '0');
/** When a photo was taken, as its window says it: 「2026-10-06 14:32」. */
const when = (at: number) => {
  const d = new Date(at);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export interface Countdown {
  /** Shows `n` (3, 2, 1) big in the middle of the screen. */
  count(n: number): void;
  /** The flash: the screen goes white and fades back. */
  flash(): void;
  /** Takes the number away (the countdown was cut short, or you stepped out of the booth). */
  clear(): void;
}

/** The countdown over the screen, for whoever is in the booth: made the first time it's wanted. */
export function countdownLayer(): Countdown {
  let layer: HTMLElement | null = null;
  const make = () => {
    if (layer) return layer;
    layer = h('div.photo-countdown', { 'aria-hidden': 'true' });
    document.body.append(layer);
    return layer;
  };
  return {
    count(n) {
      const el = make();
      el.replaceChildren(h('span.photo-count', {}, String(n)));
    },
    flash() {
      const el = make();
      el.replaceChildren(h('div.photo-flash'));
    },
    clear() {
      layer?.replaceChildren();
    },
  };
}

/** The wall of photos, opened with E there: photo `start` big (the newest first), and all of them to pick from along the bottom. */
export function openPhotoWall(photos: readonly PhotoInfo[], start = 0): Modal {
  let at = Math.max(0, Math.min(photos.length - 1, start));
  // The print says when it was taken, along its bottom.
  const big = h('img.photo-wall-big', { alt: '' }) as HTMLImageElement;
  const strip = h('div.photo-wall-strip');
  const thumbs = photos.map((p, i) =>
    h('button.photo-wall-thumb', { type: 'button', 'aria-label': when(p.at), onclick: () => pick(i) }, h('img', { src: photoUrl(p.id), alt: '', loading: 'lazy' })),
  );
  strip.append(...thumbs);
  const pick = (i: number) => {
    at = (i + photos.length) % photos.length;
    big.src = photoUrl(photos[at].id);
    big.alt = when(photos[at].at);
    thumbs.forEach((t, j) => t.classList.toggle('on', j === at));
  };
  const el = h(
    'div.ui-window.photo-wall',
    { role: 'dialog', 'aria-label': tr('Photo wall') },
    h('header.ui-titlebar', {}, icon('image'), h('h2', {}, tr('Photo wall'))),
    h('div.ui-body', {}, big),
    h('footer.ui-footer', {}, strip),
  );
  const modal = openModal(el, { doing: tr('looking at the photo wall'), onClose: () => window.removeEventListener('keydown', onKey, true) });
  // The arrow keys go through the photos, as the strip does.
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    e.stopPropagation();
    pick(at + (e.key === 'ArrowLeft' ? -1 : 1));
  };
  window.addEventListener('keydown', onKey, true);
  pick(at);
  return modal;
}
