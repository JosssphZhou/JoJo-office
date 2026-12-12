import { tr, trf } from '../../i18n';
import { DRINKS, type Drink } from '../../../shared/rooftop';
import { h, openModal } from '../../ui/dom';

export interface BarOptions {
  /** Had enough: nothing stronger than water or a mocktail. */
  cutOff: boolean;
  order(d: Drink): void;
}

/** How hard a drink hits, for the menu. */
function kick(d: Drink): string {
  if (d.strength < 0) return tr("💧 sobers you up a little");
  if (d.strength === 0) return tr("no alcohol");
  return d.strength >= 0.55 ? tr("🌀🌀🌀 strong") : d.strength >= 0.4 ? tr("🌀🌀 goes to your head") : tr("🌀 light");
}

/** The rooftop bar's menu: pick a drink and the bartender pours it. */
export function openBar(opts: BarOptions) {
  const close = h('button.btn.close', { 'aria-label': tr("Close") }, '✕');
  const list = h(
    'ul.svc-list',
    {},
    ...DRINKS.map((d) => {
      const refused = opts.cutOff && d.strength > 0;
      const li = h(
        'li',
        {
          tabindex: refused ? -1 : 0,
          role: 'button',
          'aria-disabled': String(refused),
          title: refused ? tr("The bartender won't pour you another") : trf("Order a {0}", tr(d.name)),
          style: refused ? 'opacity:.45;cursor:not-allowed' : '',
        },
        h('span.jb-icon', { style: 'font-size:26px' }, d.emoji),
        h('div.svc-main', {}, h('div.svc-title', {}, tr(d.name)), h('div.svc-meta', {}, `${tr(d.blurb)}\u2003${kick(d)}`)),
      );
      const pick = () => {
        if (refused) return;
        modal.close();
        opts.order(d);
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
  const el = h(
    'div.modal.jukebox',
    { role: 'dialog', 'aria-label': tr("Bar") },
    h('header', {}, h('h2', {}, tr("🍸 Sky Bar")), close),
    h(
      'div.body',
      {},
      opts.cutOff ? h('p.setting-note', { style: 'margin:0 0 12px;font-weight:800' }, tr("🙅 The bartender thinks you've had enough. Water's on the house.")) : null,
      list,
    ),
  );
  const modal = openModal(el);
  close.addEventListener('click', () => modal.close());
  setTimeout(() => (list.querySelector('li[tabindex="0"]') as HTMLElement | null)?.focus(), 30);
}
