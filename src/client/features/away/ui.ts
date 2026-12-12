import { tr } from '../../i18n';
import './ui.css';
import type { AwayPick } from '../../../shared/away';
import { h, openModal } from '../../ui/dom';

/** The front door's way out: an hour, half a day or a ride, and nothing else to read. */
export function openOutDialog(pick: (p: AwayPick) => void) {
  const close = h('button.btn.close', { type: 'button', 'aria-label': tr("Close") }, '✕');
  const choice = (p: AwayPick, label: string) =>
    h('button.away-pick', {
      type: 'button',
      'data-pick': p,
      onclick: () => {
        modal.close();
        pick(p);
      },
    }, label);
  const el = h(
    'div.modal.away-out',
    { role: 'dialog', 'aria-label': tr("Going out") },
    h('header', {}, h('h2', {}, tr("Going out")), close),
    h('div.away-picks', {}, choice('hour', tr("An hour")), choice('halfday', tr("Half a day")), choice('ride', tr("Ride"))),
  );
  const modal = openModal(el);
  close.addEventListener('click', () => modal.close());
  return modal;
}
