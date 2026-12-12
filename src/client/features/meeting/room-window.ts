// The meeting room's window while the office watches herdr (see room.ts): the reviews on the left
// (the one at the table, the others going on, the day's, and older ones whose panes are still open),
// and on the right the one picked: where it stands, round by round, who is in it, and its files.
// Everything in it only looks: a person opens their staff card or their terminal, a file opens to read.
import { tr, trf } from '../../i18n';
import type { RoomDocReply, RoomFile, RoomFileKind, RoomMeeting, RoomSeat, RoomState } from '../../../shared/meeting-room';
import { h, openModal, type Modal } from '../../ui/dom';
import { icon, withIcon } from '../../ui/kit';
import { markdownFile } from '../../ui/markdown';
import { statusText } from '../staffcard/logic';
import { LOBBY_FLOOR, clockText, elapsed, issuesText, phaseText, phaseTone, roleText, roomLine, roomView, roundOutcome, roundText, sinceOf, type RoomOn, type Tone } from './room-logic';
import './room.css';

export interface RoomWindowDeps {
  state(): RoomState;
  /** Hears when the room's state changes; the returned function stops it. */
  watch(fn: () => void): () => void;
  floor(): string | null;
  floorName(id: string | undefined): string;
  /** Whether an employee is on the floor you're on (only then is there a card or a terminal to open). */
  here(workerId: string): boolean;
  openCard(workerId: string): void;
  openTerminal(workerId: string): void;
}

const FILE_LABEL: Record<RoomFileKind, () => string> = {
  task: () => tr('Task brief'),
  brief: () => tr('Review brief'),
  report: () => tr('Review report'),
  rework: () => tr('Rework brief'),
  handoff: () => tr('Handoff'),
};

/** The kit's tag for each tone (see ui/kit): where a review stands is the one place color is used. */
const TAG: Record<Tone, string> = { info: 'info', warning: 'warn', danger: 'bad', success: 'ok', neutral: '' };
export const toneTag = (text: string, tone: Tone): HTMLElement => h('span', { class: `ui-tag ${TAG[tone]}` }, text);

const docError = (error: Extract<RoomDocReply, { error: string }>['error']): string =>
  error === 'missing' ? tr('This file is gone') : error === 'stale' ? tr('This list is out of date') : tr("This file can't be opened here.");

async function fetchDoc(token: string): Promise<RoomDocReply> {
  try {
    const res = await fetch(`/meetings/doc?${new URLSearchParams({ t: token })}`, { credentials: 'same-origin', cache: 'no-store' });
    return (await res.json()) as RoomDocReply;
  } catch {
    return { error: 'unavailable' };
  }
}

/** Opens one of a review's files to read: as the markdown it is, with nothing in it to click through to. */
async function showDoc(file: RoomFile, meeting: RoomMeeting) {
  const label = FILE_LABEL[file.kind]();
  const note = h('p.ui-note', {}, tr('Loading…'));
  const body = h('div.ui-body.ui-scroll.room-doc-body', {}, note);
  const title = h('div.room-doc-title', {}, h('h2', {}, file.round && file.kind !== 'task' ? `${label}\u2003${roundText(file.round)}` : label), h('span.room-doc-name', {}, `${meeting.title}\u2003${file.name}`));
  const el = h('div.ui-window.room-doc', { role: 'dialog', 'aria-label': label }, h('header.ui-titlebar', {}, icon('file-text'), title), body);
  openModal(el, { doing: trf('Reading {0}', file.name), reading: true });
  const reply = await fetchDoc(file.token);
  if ('error' in reply) {
    note.textContent = docError(reply.error);
    note.classList.add('bad');
    return;
  }
  const text = markdownFile(reply.text || tr('(Empty file)'));
  // A task file's links are paths on the machine it was written on: shown as text, not followed.
  for (const a of text.querySelectorAll('a')) if (!/^https?:/i.test(a.getAttribute('href') ?? '')) a.replaceWith(...a.childNodes);
  for (const img of text.querySelectorAll('img')) if (!/^https?:/i.test(img.getAttribute('src') ?? '')) img.remove();
  body.replaceChildren(...(reply.truncated ? [h('p.ui-note', {}, tr('This file is long; only the first 256 KB is shown.'))] : []), text);
}

/** Opens the meeting room's window; `pick` is the meeting to show first (the one at the table, when there is one). */
export function openRoomWindow(deps: RoomWindowDeps, pick?: string): Modal {
  let building = false;
  let picked = pick;
  const sub = h('span.room-sub');
  const scope = h('div.ui-seg.room-scope', { role: 'radiogroup' });
  const list = h('nav.room-list.ui-scroll', { 'aria-label': tr('Reviews') });
  const detail = h('section.room-detail.ui-scroll');
  const el = h('div.ui-window.room-window', { role: 'dialog', 'aria-label': tr('Review desk') }, h('header.ui-titlebar', {}, icon('meeting'), h('h2', {}, tr('Review desk')), sub, scope), h('div.room-body', {}, list, detail));

  const fileButton = (f: RoomFile, m: RoomMeeting, label = FILE_LABEL[f.kind]()) => h('button.ui-btn.sm.room-file', { type: 'button', title: f.name, onclick: () => void showDoc(f, m) }, label);

  function row(m: RoomMeeting, wide: boolean, state: RoomOn) {
    const meta = [wide ? deps.floorName(m.floor) : '', roundText(m.round), m.live ? elapsed(state.now - sinceOf(m)) : clockText(sinceOf(m), state.now)].filter(Boolean).join('\u2003');
    return h(
      'button.ui-row.room-row',
      { type: 'button', 'aria-current': m.id === picked ? 'true' : undefined, onclick: () => ((picked = m.id), draw()) },
      h('span.room-row-title', {}, m.title),
      h('span.room-row-meta', {}, toneTag(phaseText(m.phase), phaseTone(m.phase)), h('span.room-time', {}, meta)),
    );
  }

  function person(s: RoomSeat) {
    const here = deps.here(s.workerId);
    const where = here ? (s.chair ? tr('At the table') : statusText(s.status)) : trf('On {0}', deps.floorName(s.floor));
    const open = h(
      'button.ui-row.room-person',
      { type: 'button', disabled: !here, title: here ? tr('Open the staff card') : where, onclick: () => deps.openCard(s.workerId) },
      h('span.room-role', {}, s.round ? `${roleText(s.role)}\u2003${roundText(s.round)}` : roleText(s.role)),
      h('span.room-name', {}, s.name),
      h('span', { class: `room-state ${here ? s.status : ''}` }, where),
    );
    const terminal = h('button.ui-btn.sm', { type: 'button', disabled: !here, onclick: () => (modal.close(), deps.openTerminal(s.workerId)) }, ...withIcon('terminal', tr('Terminal'), { size: 14 }));
    return h('li', {}, open, terminal);
  }

  function showMeeting(m: RoomMeeting, state: RoomOn) {
    const last = m.rounds[m.rounds.length - 1];
    const facts = [m.task, deps.floorName(m.floor), m.live ? elapsed(state.now - sinceOf(m)) : clockText(sinceOf(m), state.now), issuesText(last)].filter(Boolean).join('\u2003');
    const rounds = h(
      'ol.room-rounds',
      {},
      ...m.rounds.map((r) => {
        const out = roundOutcome(r);
        const files = m.files.filter((f) => f.round === r.n && f.kind !== 'task' && f.kind !== 'handoff');
        return h(
          'li',
          { class: out.tone },
          h('div.room-round', {}, h('span.room-round-n', {}, roundText(r.n)), h('span', { class: `room-out ${out.tone}` }, out.text), h('span.room-time', {}, clockText(r.reportAt ?? r.briefAt ?? m.at, state.now)), h('span.room-files', {}, ...files.map((f) => fileButton(f, m)))),
          r.issues.length ? h('ul.room-issues', {}, ...r.issues.map((i) => h('li', {}, i)), r.issueCount > r.issues.length ? h('li.more', {}, trf('{0} more in the report', r.issueCount - r.issues.length)) : null) : null,
        );
      }),
    );
    const others = m.files.filter((f) => f.kind === 'task' || f.kind === 'handoff');
    detail.replaceChildren(
      h('div.room-head', {}, toneTag(phaseText(m.phase), phaseTone(m.phase)), h('h3', {}, m.title), h('p.room-meta', {}, facts)),
      h('h4', {}, tr('Rounds')),
      rounds,
      h('h4', {}, tr('In the review')),
      m.seats.length ? h('ul.room-people', {}, ...m.seats.map(person)) : h('p.ui-empty', {}, tr('Their panes have all closed')),
      ...(others.length ? [h('h4', {}, tr('Files')), h('div.room-files', {}, ...others.map((f) => fileButton(f, m, f.kind === 'task' ? f.name.replace(/\.md$/, '') : undefined)))] : []),
    );
  }

  const blank = (title: string) => h('div.room-blank', {}, h('h3', {}, title));

  function draw() {
    const state = deps.state();
    const floor = deps.floor();
    const lobby = !floor || floor === LOBBY_FLOOR;
    const wide = lobby || building;
    sub.textContent = [wide ? tr('Whole building') : deps.floorName(floor), roomLine(state, building ? null : floor), state.on && state.replay ? trf('Replay {0}', clockText(state.now, Date.now())) : ''].filter(Boolean).join('\u2003');
    scope.replaceChildren(
      ...(lobby || !state.on
        ? []
        : [false, true].map((all) => h('button.ui-chip', { type: 'button', role: 'radio', 'aria-checked': String(all === building), onclick: () => ((building = all), draw()) }, all ? tr('Whole building') : tr('This floor only')))),
    );
    if (!state.on) {
      list.replaceChildren();
      detail.replaceChildren(blank(tr('Task folders not connected')));
      return;
    }
    const view = roomView(state, floor, building);
    const groups: [string, RoomMeeting[]][] = [
      [tr('At the table'), view.table ? [view.table] : []],
      [view.table ? tr('Also in progress') : tr('In progress'), view.also],
      [tr('Last 24 hours'), view.recent],
      [tr('Earlier, panes still open'), view.older],
    ];
    const shown = view.all.find((m) => m.id === picked) ?? view.all[0];
    picked = shown?.id;
    const keep = list.scrollTop;
    list.replaceChildren(...groups.filter(([, rows]) => rows.length).flatMap(([name, rows]) => [h('h4', {}, name, h('span.room-count', {}, String(rows.length))), ...rows.map((m) => row(m, wide, state))]));
    list.scrollTop = keep;
    if (!shown) {
      detail.replaceChildren(blank(tr('No review in session')));
      return;
    }
    const at = detail.dataset.meeting === shown.id ? detail.scrollTop : 0;
    showMeeting(shown, state);
    detail.dataset.meeting = shown.id;
    detail.scrollTop = at;
  }

  const stop = deps.watch(draw);
  const modal = openModal(el, { onClose: stop, doing: tr('At the review desk') });
  draw();
  return modal;
}
