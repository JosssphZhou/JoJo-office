import { MAX_DECISION_TEXT, type CastleServerMsg } from '../../../shared/castle';
import { tr } from '../../i18n';
import { h, openModal, toast } from '../../ui/dom';
import { icon } from '../../ui/kit';
import './ui.css';

type Card = Extract<CastleServerMsg, { t: 'castle.decision.doc' }>;

/** A receipt from the server closes the card; sending alone never removes a figure from the line. */
export function openDecision(card: Card, send: (text?: string, choice?: string) => void) {
  const body = h('div.ui-body', {},
    h('p.castle-decision-waiting', {}, tr('Waiting for a decision'), ': ', tr(card.waiting)),
    h('pre.castle-decision-text', {}, card.body));
  const win = h('div.ui-window.castle-decision', { role: 'dialog', 'aria-label': card.title },
    h('header.ui-titlebar', {}, h('span.ui-iconblock', {}, icon('clipboard-list', { size: 14 })), h('h2', {}, card.title)), body);
  const buttons: HTMLButtonElement[] = [];
  const input = h('input.ui-input', { type: 'text', maxlength: MAX_DECISION_TEXT, placeholder: tr('My decision'), 'aria-label': tr('My decision') });
  const status = h('p.castle-decision-status', { role: 'status' });
  let pending = false;
  function submit(text?: string, choice?: string) {
    if (pending) return;
    pending = true;
    buttons.forEach(b => b.disabled = true);
    input.disabled = true;
    status.textContent = tr('Saving decision…');
    send(text, choice);
  }
  function button(label: string, run: () => void, recommended = false) {
    const b = h('button.ui-btn', { type: 'button', class: recommended ? 'primary' : '', onclick: run }, label);
    buttons.push(b);
    return b;
  }
  if (card.canDecide) {
    const controls = h('div.castle-decision-controls');
    if (card.options.length) {
      for (const option of card.options) controls.append(button(option.text + (option.recommended ? ` (${tr('Recommended')})` : ''), () => submit(undefined, option.id), option.recommended));
    } else {
      const form = h('form.castle-decision-input', { onsubmit: e => { e.preventDefault(); if (input.value.trim()) submit(input.value); } },
        h('label', {}, tr('My decision'), input), button(tr('Confirm decision'), () => { if (input.value.trim()) submit(input.value); }, true));
      controls.append(form);
    }
    controls.append(button(tr('Already decided'), () => submit()), status);
    body.append(controls);
  }
  const modal = openModal(win, { doing: tr('Reading pending decisions') });
  return {
    id: card.id,
    close: () => modal.close(),
    saved(ok: boolean) {
      if (ok) { modal.close(); return; }
      pending = false;
      buttons.forEach(b => b.disabled = false);
      input.disabled = false;
      status.textContent = '';
      toast(tr('Decision not saved'), 'warn');
    },
  };
}
