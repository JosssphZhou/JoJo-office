import { tr } from '../../i18n';
// The card a draw ends on, on the page of whoever drew: the capsule's prize drawn on a little you (the dressing
// room's picture of it, features/wardrobe/thumbs.ts), its name and a ribbon in its rarity's color. ✕ or Esc
// closes it (ui/dom.ts's openModal), the office taking the mouse straight back (input/focus.ts).
import type { Rarity } from '../../../shared/gacha';
import { h, openModal, type Modal } from '../../ui/dom';
import { icon } from '../../ui/kit';
import { RARITY_COLOR } from './machine';
import './ui.css';

/** Each rarity's name on the ribbon: 普通, 稀有, 很稀有. */
const RARITY_NAME: Record<Rarity, () => string> = { common: () => tr('Common'), rare: () => tr('Rare'), epic: () => tr('Very rare') };

/** Opens the card for `name`, as rare as `rarity`, with `picture` (a canvas the dressing room's pictures draw on). */
export function openPrizeCard(name: string, rarity: Rarity, picture: HTMLElement, onClose: () => void): Modal {
  picture.classList.add('gacha-art');
  const el = h(
    'div.ui-window.gacha-card',
    { role: 'dialog', 'aria-label': tr('Capsule machine') },
    h('header.ui-titlebar', {}, icon('sparkle'), h('h2', {}, tr('Capsule machine'))),
    h(
      'div.ui-body.gacha-body',
      {},
      h('div.gacha-pic', { style: `--rarity:${RARITY_COLOR[rarity]}` }, picture),
      h('p.gacha-name', {}, name),
      h('span.gacha-ribbon', { class: `is-${rarity}` }, RARITY_NAME[rarity]()),
    ),
  );
  return openModal(el, { doing: tr('Opening a capsule'), onClose });
}
