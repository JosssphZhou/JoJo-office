import { tr } from '../../i18n';
// The dressing room's window: the wardrobe's tabs down the left, and the things in the one picked as a
// grid of tiles on the right, each its picture (drawn live, see thumbs.ts) and name, a tick on what you
// have on. Picking a tile puts it on (or a piece you have on, back off); the button at the bottom puts you
// back as you were. A prize the lobby's capsule machine hasn't given yet is a locked tile (features/gacha).
// The robe colors' tab is only there for the king, who alone wears the robes. It stands
// on the right of the screen over a clear backdrop, so the mirror stays in view, and ✕ or Esc closes it
// (ui/dom.ts's openModal), the office taking the mouse straight back (input/focus.ts).
import { h, openModal } from '../../ui/dom';
import { icon, withIcon } from '../../ui/kit';
import type { Look } from '../../../shared/avatar';
import type { WearCategory, WearEntry } from '../../world/character/wear-catalog';
import { TABS, forKingOnly, itemsIn, wearing } from './looks';
import './ui.css';

export interface WardrobeWindowOptions {
  /** Your look now. */
  look(): Look;
  /** Whether you are the king, who alone wears the robes. */
  king(): boolean;
  /** Whether `item` is locked: a prize of the capsule machine not drawn yet (see looks.ts locked). */
  locked(item: WearEntry): boolean;
  /** `item`'s picture, as it looks on you. */
  picture(item: WearEntry): HTMLElement;
  pick(item: WearEntry): void;
  /** Back to how you were before the dressing room. */
  reset(): void;
  onClose(): void;
}

export interface WardrobeWindow {
  readonly closed: boolean;
  close(): void;
  /** Draws the ticks again, for a look that changed. */
  refresh(): void;
}

/** The tab you were last on, for next time this page opens the window. */
let lastTab: WearCategory = 'suit';

export function openWardrobeWindow(o: WardrobeWindowOptions): WardrobeWindow {
  const grid = h('div.wardrobe-grid', { role: 'tabpanel' });
  const tabs = h('div.wardrobe-tabs', { role: 'tablist', 'aria-orientation': 'vertical' });
  let tab: WearCategory = lastTab;

  const tile = (item: WearEntry) => {
    const name = tr(item.name);
    const on = wearing(o.look(), item, o.king());
    const off = forKingOnly(item) && !o.king();
    const shut = !off && o.locked(item);
    const picture = o.picture(item);
    picture.classList.add('wardrobe-art');
    return h(
      'button.wardrobe-tile',
      {
        type: 'button',
        class: on ? 'on' : shut ? 'locked' : '',
        'aria-pressed': String(on),
        disabled: off || shut,
        title: name,
        onclick: () => o.pick(item),
      },
      picture,
      h('span.wardrobe-name', {}, name),
      shut ? h('span.wardrobe-lock', { 'aria-label': tr('Locked') }, icon('lock', { size: 12 })) : null,
      on ? h('span.wardrobe-tick', { 'aria-label': tr('Wearing') }, icon('check', { size: 14 })) : null,
    );
  };

  const paint = () => {
    const shown = TABS.filter((t) => t.id !== 'robe' || o.king());
    if (!shown.some((t) => t.id === tab)) tab = 'suit';
    tabs.replaceChildren(
      ...shown.map((t) => {
        const count = itemsIn(t.id).length;
        return h(
          'button.ui-row.wardrobe-tab',
          { type: 'button', role: 'tab', 'aria-selected': String(t.id === tab), class: t.id === tab ? 'on' : '', onclick: () => ((tab = lastTab = t.id), paint()) },
          h('span.grow', {}, t.name()),
          h('span.meta', {}, String(count)),
        );
      }),
    );
    const items = itemsIn(tab);
    grid.replaceChildren(...(items.length ? items.map(tile) : [h('p.ui-empty.wardrobe-empty', {}, tr('Nothing here yet'))]));
  };

  const reset = h('button.ui-btn.wardrobe-reset', { type: 'button', onclick: () => o.reset() }, ...withIcon('undo-2', tr('Back to default')));
  const el = h(
    'div.ui-window.wardrobe',
    { role: 'dialog', 'aria-label': tr('Dressing room') },
    h('header.ui-titlebar', {}, icon('person-spark'), h('h2', {}, tr('Dressing room'))),
    h('div.ui-body.wardrobe-body', {}, tabs, grid),
    h('footer.ui-footer', {}, reset),
  );
  let closed = false;
  const modal = openModal(el, {
    // A stray click on the scene beside it shouldn't close it.
    backdropCloses: false,
    doing: tr('Trying on outfits'),
    onClose() {
      closed = true;
      o.onClose();
    },
  });
  modal.backdrop.classList.add('wardrobe-backdrop');
  paint();
  return {
    get closed() {
      return closed;
    },
    close: () => modal.close(),
    refresh: paint,
  };
}
