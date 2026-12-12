// The model and task rows on the staff card, and the window that shows a task's file.
import { tr, trf } from '../../i18n';
import type { StaffDetails, StaffDoc, StaffDocReply } from '../../../shared/protocol';
import { h, openModal } from '../../ui/dom';
import { modelRows, stageText } from './logic';
import './ui.css';

const docError = (error: Extract<StaffDocReply, { error: string }>['error']): string =>
  error === 'missing' ? tr("This file is gone")
  : error === 'stale' ? tr("This card is out of date")
  : tr("This file can't be opened here.");

/** Asks the office for one of a task's files (it names the registration by its token, never a path). */
async function fetchDoc(workerId: string, token: string, kind: StaffDoc): Promise<StaffDocReply> {
  try {
    const res = await fetch(`/staff/doc?${new URLSearchParams({ w: workerId, t: token, k: kind })}`, { credentials: 'same-origin' });
    return (await res.json()) as StaffDocReply;
  } catch {
    return { error: 'unavailable' };
  }
}

/** Opens a read-only window with the task's brief or its handoff. */
export async function showStaffDoc(workerId: string, task: NonNullable<StaffDetails['task']>, kind: StaffDoc) {
  const title = kind === 'task' ? tr("Task brief") : tr("Handoff");
  const note = h('p.staff-doc-note', {}, tr("Loading…"));
  const text = h('pre.staff-doc-text');
  const el = h('div.modal.staff-doc', { role: 'dialog', 'aria-label': title }, h('header', {}, h('h2', {}, `${title}\u2003${task.name}`)), h('div.body', {}, note, text));
  openModal(el, { doing: trf("📄 reading {0}", task.name) });
  const reply = await fetchDoc(workerId, task.token, kind);
  if ('error' in reply) {
    note.textContent = docError(reply.error);
    note.classList.add('bad');
    text.remove();
    return;
  }
  note.textContent = reply.truncated ? tr("This file is long; only the first 256 KB is shown.") : '';
  note.classList.toggle('hidden', !reply.truncated);
  text.textContent = reply.text || tr("(Empty file)");
}

/** The model and task rows of a staff card: what each field says, or 未上报 when it isn't known. */
export class StaffFacts {
  readonly el = h('dl.staff-facts');

  constructor(private readonly open: (task: NonNullable<StaffDetails['task']>, kind: StaffDoc) => void) {}

  update(staff: StaffDetails | undefined) {
    const rows = modelRows(staff);
    const known = (label: string, value: string | undefined, cls = '') => [h('dt', {}, label), h('dd', { class: value ? cls : 'unknown' }, value ?? tr("Not reported"))];
    const task = staff?.task;
    const files = task && h('div.staff-files', {},
      h('button.btn', { type: 'button', onclick: () => this.open(task, 'task') }, tr("Task brief")),
      h('button.btn', { type: 'button', disabled: !task.handoff, title: task.handoff ? undefined : tr("The executor has not written a handoff yet"), onclick: () => this.open(task, 'handoff') }, tr("Handoff")));
    this.el.replaceChildren(
      ...known(tr("Model in use"), rows.actual),
      ...(rows.requested ? known(tr("Dispatched with"), rows.requested + (rows.differs ? ` ${tr("(not the model in use)")}` : ''), rows.differs ? 'differs' : '') : []),
      ...(rows.executor ? known(tr("Runs through"), rows.executor) : []),
      h('dt', {}, tr("Task")),
      h('dd', { class: task ? '' : 'unknown' }, ...(task ? [h('span', { class: `staff-stage ${staff?.stage ?? 'working'}` }, stageText(staff?.stage ?? 'working')), task.name, files] : [tr("Not reported")])),
    );
  }
}
