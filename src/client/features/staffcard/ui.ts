import { tr, trf } from '../../i18n';
// The staff card (a click on an employee): his name and status on the wooden bar, his pane's live
// terminal filling the rest, and 打开终端窗口 under it. Everything else about him is in the terminal.
import type { WorkerInfo } from '../../../shared/protocol';
import { visiting } from '../../shared/visitor';
import { h, openModal, type Modal } from '../../ui/dom';
import { closeHint } from '../live-terminal/hint';
import { frameWindow } from '../live-terminal/frame';
import type { LiveViewOptions } from '../live-terminal/view';
import { mainPlaque } from './main-card';
import { PrTag } from './pr-tag';
import { staffCardExtensions, type StaffCardExtension } from './extensions';
import { statusText, titleOf } from './logic';
import './ui.css';

export interface CardHooks {
  /** The main conversation can keep talking while the boss rides the elevator. */
  elevator?(): void;
  /** The boss pressed 打开终端窗口. */
  jump(id: string): void;
  /** Puts the pane's live terminal into `parent` (see features/live-terminal). */
  mountTerminal(parent: HTMLElement, id: string, opts: LiveViewOptions): Promise<EmbeddedTerminal | undefined>;
  /** The card closed, by ✕, Esc or a click outside it. */
  closed(id: string): void;
}

/** What the card holds on to of its terminal. */
interface EmbeddedTerminal { dispose(): void; fit(): void }

/** One open staff card; its bar redraws as the employee changes. */
export class StaffCardView {
  private readonly modal: Modal;
  private readonly title = h('h2');
  private readonly chip = h('span.staff-chip');
  private readonly pr = new PrTag();
  /** What went wrong with the terminal (it says nothing while it works). */
  private readonly termStatus = h('span.term-status.staff-term-status', { role: 'status' });
  private readonly termBox = h('div.term-box.staff-term');
  private readonly extensions: StaffCardExtension[];
  private worker: WorkerInfo;
  private terminal: EmbeddedTerminal | undefined;
  private gone = false;

  constructor(
    worker: WorkerInfo,
    hooks: CardHooks,
  ) {
    this.worker = worker;
    this.extensions = staffCardExtensions(worker);
    // A visitor's card has no way to reach the employee: no pane to go to, no terminal to type in.
    const visitor = visiting();
    // ⌘Esc closes the card from inside its terminal too, where Esc is the pane's (the ✕ openModal adds is the button).
    // The main conversation's card (the one with the elevator, features/owl) wears the game frame (main-card.ts).
    const main = !!hooks.elevator;
    const header = h('header', {}, main ? mainPlaque(this.title) : this.title, this.termStatus, this.chip, this.pr.el, !visitor && closeHint());
    const body = h('div.body', {}, ...this.extensions.map(extension => extension.el), this.termBox);
    const footer = !visitor && h('footer', {}, hooks.elevator && h('button.btn', { type: 'button', onclick: hooks.elevator }, tr('Elevator')), h('button.btn.primary', { type: 'button', onclick: () => hooks.jump(worker.id) }, tr('Open terminal window')));
    const el = h(main ? 'div.modal.term-window.staff-card.main-card' : 'div.modal.term-window.staff-card', { role: 'dialog', 'aria-label': tr("Staff card") }, header, body, footer);
    this.modal = openModal(el, { acrossFloors: !!hooks.elevator, onClose: () => { this.gone = true; this.extensions.forEach(extension => extension.dispose()); frame.dispose(); this.terminal?.dispose(); hooks.closed(worker.id); }, doing: trf("🙋 Viewing {0}", titleOf(worker)) });
    this.modal.backdrop.classList.add('term-backdrop', 'staff-backdrop');
    const frame = frameWindow(el, () => this.terminal?.fit());
    hooks.mountTerminal(this.termBox, worker.id, {
      typing: false,
      status: (text, failed) => { this.termStatus.textContent = text; this.termStatus.classList.toggle('failed', failed); },
      leave: () => this.close(),
      alive: () => !this.gone,
      wants: frame.wants,
      holdsFont: frame.holdsFont,
      narrows: frame.narrows,
    }).then(view => {
      if (!view) return;
      if (this.gone) return view.dispose();
      this.terminal = view;
    }).catch(() => { this.termStatus.textContent = tr('The terminal could not load. Please try again.'); this.termStatus.classList.add('failed'); });
    this.draw();
  }

  get id(): string {
    return this.worker.id;
  }

  update(worker: WorkerInfo) {
    this.worker = worker;
    this.draw();
  }

  private draw() {
    const w = this.worker;
    this.title.textContent = titleOf(w);
    this.chip.textContent = statusText(w.status);
    this.chip.className = `staff-chip ${w.status}`;
    this.pr.update(w);
    this.extensions.forEach(extension => extension.update(w));
  }

  close() {
    this.modal.close();
  }
}
