import type { WorkerInfo } from '../../../shared/protocol';
import type { DispatchJudgement, DispatchJudgementSummary } from '../../../shared/dispatch-judgement';
import { tr, trf } from '../../i18n';
import { h, openModal, type Modal } from '../../ui/dom';
import type { StaffCardExtension } from '../staffcard/extensions';
import { modelWithEffort } from '../deliverables/logic';
import { assignmentName, choiceName, judgementSummary, recordText } from './logic';
import './ui.css';

function detail(d: DispatchJudgement) {
  const heading = h('p.judgement-result', {}, judgementSummary(d));
  const selected = h('p', {}, trf('Selected: {0}', choiceName(d.choice)));
  const actual = d.actual && h('p', {}, trf('Dispatched with: {0}', assignmentName(d.actual)));
  const body = h('div.judgement-detail', {}, h('h3', {}, recordText(d.title) || tr('This assignment')), d.question && h('p', {}, recordText(d.question)), heading, selected, actual);
  const table = h('table', {}, h('thead', {}, h('tr', {}, ...['Option', 'Probability', 'Rank'].map(label => h('th', { scope: 'col' }, tr(label))))));
  const rows = h('tbody');
  for (const o of d.options) {
    rows.append(h('tr', { class: o.key === d.choice ? 'selected' : '' },
      h('td', {}, assignmentName(o), o.effort && h('small', {}, o.effort), o.description && h('p', {}, recordText(o.description))),
      h('td', {}, o.probability === undefined ? tr('Not reported') : `${(o.probability * 100).toFixed(1)}%`),
      h('td', {}, o.key === d.choice ? tr('Selected') : o.key === d.runnerUp ? tr('Second choice') : '—')));
  }
  table.append(rows); body.append(table);
  return body;
}

function recentRows(recent: readonly DispatchJudgementSummary[]) {
  const list = h('ol.judgement-recent');
  for (const d of recent.slice(0, 10)) list.append(h('li', {},
    h('strong', {}, recordText(d.title) || tr('This assignment')),
    h('span', {}, judgementSummary(d)),
    d.runnerUp && h('small', {}, trf('Second choice {0}', choiceName(d.runnerUp)))));
  return h('section', {}, h('h3', {}, tr('Ten recent dispatch judgements')), list);
}

export class JudgementRow implements StaffCardExtension {
  readonly el = h('div.dispatch-judgement-row', { hidden: true });
  private readonly value = h('span');
  private readonly button = h('button.btn', { type: 'button', onclick: () => this.show() }, tr('Dispatch judgement'));
  private modal: Modal | undefined;
  private body: HTMLElement | undefined;
  private current: DispatchJudgement | undefined;
  private recent: DispatchJudgementSummary[] = [];

  constructor(worker: WorkerInfo) {
    this.el.append(h('span.dispatch-judgement-label', {}, tr('Dispatched with')), this.value, this.button);
    this.update(worker);
  }

  update(worker: WorkerInfo) {
    const staff = worker.staff;
    if (this.current?.id !== staff?.dispatchJudgement?.id) this.dispose();
    this.current = staff?.dispatchJudgement;
    this.recent = staff?.recentDispatchJudgements ?? [];
    this.el.hidden = !staff?.requestedModel;
    this.button.hidden = !this.current;
    this.value.replaceChildren(this.current ? judgementSummary(this.current) : staff?.requestedModel ? modelWithEffort(staff.requestedModel, staff.requestedEffort) : '');
    if (this.current?.runnerUp) this.value.append(h('small', {}, trf('Second choice {0}', choiceName(this.current.runnerUp))));
    if (this.body && this.current) this.body.replaceChildren(detail(this.current), recentRows(this.recent));
  }

  private show() {
    if (!this.current || this.modal) return;
    this.body = h('div.body', {}, detail(this.current), recentRows(this.recent));
    const el = h('div.modal.dispatch-judgement', { role: 'dialog', 'aria-label': tr('Dispatch judgement') }, h('header', {}, h('h2', {}, tr('Dispatch judgement'))), this.body);
    this.modal = openModal(el, { backdropCloses: false, onClose: () => { this.modal = undefined; this.body = undefined; if (this.el.isConnected) this.button.focus({ preventScroll: true }); } });
    el.querySelector<HTMLButtonElement>('.close')?.focus();
  }

  dispose() { this.modal?.close(); }
}
