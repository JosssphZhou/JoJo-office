import type { Net } from '../../net';
import { store } from '../../state';
import { tr, trf } from '../../i18n';
import { h, openModal } from '../../ui/dom';
import { visiting } from '../../shared/visitor';
import type { TerminalFind } from '../../ui/terminal';
import { mountLiveTerminal } from './view';
import { closeHint } from './hint';
import { frameWindow } from './frame';

/**
 * A laptop's terminal: the pane's, on the window every terminal is shown in (frame.ts) as the owl's card and an
 * employee's show it, but typed into from the start. Every key goes to the pane, Esc included, so the way out is
 * one Ghostty never sends a pane: ⌘Esc, the ✕, or a click outside the window. In the visitor office the screen is only to be
 * read (view.ts), so no key goes anywhere and Esc closes the window like any other.
 */
export function openLiveTerminal(net: Net, id: string, onClose: () => void, find?: TerminalFind, known?: { name: string; topic?: string }) {
  const w = store.workers.get(id) ?? known;
  const name = w?.topic || w?.name || '';
  const status = h('span.term-status.live-status', { role: 'status' });
  const box = h('div.term-box');
  const demo = visiting();
  const close = h('button.btn.close', { type: 'button', 'aria-label': tr('Close'), title: demo ? tr('Close') : tr('Close (⌘Esc)'), onclick: () => modal.close() }, '✕');
  const header = h('header', {}, h('h2', {}, name), status, closeHint(demo ? 'Esc' : '⌘ Esc'), close);
  const el = h('div.modal.term-window.live-terminal', { role: 'dialog', 'aria-label': trf('{0} terminal', name) }, header, h('div.body', {}, box));
  const modal = openModal(el, { acrossFloors: id === store.owl?.workerId, escCloses: demo, closeButton: false, doing: trf('💻 in {0}\'s terminal', name), onClose: () => { frame.dispose(); view.dispose(); onClose(); } });
  modal.backdrop.classList.add('term-backdrop');
  const frame = frameWindow(el, () => view.fit());
  const view = mountLiveTerminal(box, net, id, {
    typing: true, wants: frame.wants, holdsFont: frame.holdsFont, narrows: frame.narrows,
    status: (text, failed) => { status.textContent = text; status.classList.toggle('failed', failed); },
    leave: () => modal.close(),
    find,
  });
  return { id, close: () => modal.close(), find: view.find };
}
