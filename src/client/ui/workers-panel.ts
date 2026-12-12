import { tr, trf } from '../i18n';
// The workers list in the sidebar: every worker on your floor, what it's on, and what it has spent.
// One that needs you goes to the top, in red, saying what it's asking and for how long.

import { needyFirst } from '../nextup';
import { store } from '../state';
import { DESK_BY_ID } from '../../shared/layout';
import './side.css';
import { $, h, STATUS_LABEL, timeAgo } from './dom';
import { icon, type IconName } from './kit';
import { withoutEmoji } from './plain';
import { usageLabel, usageTitle } from './usage';
import { providerLabel, providerUsageState, providerWaitingLabel, resolvedProvider, modelBadge } from './provider';

/** What a worker is on, as one line: each piece with its icon, a wide space between them. */
function subLine(pieces: ([IconName, string] | string | false | 0 | undefined | null)[]): (Node | string)[] {
  const out: (Node | string)[] = [];
  for (const piece of pieces) {
    if (!piece) continue;
    if (out.length) out.push('\u2003');
    if (typeof piece === 'string') out.push(withoutEmoji(piece));
    else out.push(icon(piece[0], { size: 12 }), piece[1]);
  }
  return out;
}

export function renderWorkers(onOpen: (id: string) => void) {
  const ul = $('workers');
  ul.replaceChildren();
  const workers = needyFirst(store.workers.values());
  for (const w of workers) {
    const asking = w.status === 'needs_input' && !w.lost;
    const provider = w.kind === 'agent' ? providerLabel(w.provider, store.project) : null;
    const providerKind = w.kind === 'agent' ? resolvedProvider(w.provider, store.project) : undefined;
    const usageState = w.kind === 'agent' ? providerUsageState(w.provider, store.project, w.usage) : undefined;
    const waiting = usageState === 'waiting' ? providerWaitingLabel(providerKind, store.project) : '';
    const usageNote = usageState === 'untracked' ? tr(" · usage untracked") : waiting ? `\u2003${waiting}` : '';
    const badge = w.kind === 'agent' ? modelBadge(w.provider, w.model, w.effort, w.usage?.model) : undefined;
    const sub = subLine([provider && (['settings', `${provider}${badge ? `\u2003${badge}` : ''}${usageNote}`] as [IconName, string]), w.worktree && (['branch', w.worktree.branch] as [IconName, string]), w.repos?.length && (['folder', trf("{0} repos", w.repos.length + 1)] as [IconName, string]), w.pr && (['git-pull-request', `PR #${w.pr.number}`] as [IconName, string]), w.activity || w.title || w.prompt]);
    // What it's stopped on, and since when, on a line of its own under its name.
    const ask = asking ? h('span.ask', {}, icon('hand', { size: 13 }), `${withoutEmoji(w.activity ?? tr("Waiting on an answer"))}${w.waitingSince ? `\u2003${timeAgo(w.waitingSince)}` : ''}`) : null;
    ul.append(
      h(
        'li',
        { class: asking ? 'needs-you-row' : '', onclick: () => onOpen(w.id), title: trf("Open {0}'s terminal", w.name) },
        h('span.dot', { style: `background:${w.color}` }),
        h('span.name', {}, w.name, sub.length ? h('span.sub', {}, ...sub) : null,
          usageState === 'tracked' && w.usage ? h('span.cost', { title: usageTitle(w.usage, providerKind) }, usageLabel(w.usage, providerKind)) : null),
        w.lost ? h('span.pill.lost', {}, tr("worktree deleted")) : h('span.pill', { class: w.status }, asking ? tr("NEEDS YOU") : (STATUS_LABEL[w.status] ?? w.status)),
        ask,
      ),
    );
  }
  // The count is the workers hired onto desks and bean bags (and a meeting's table): the board agents
  // standing at the Issues, PR and queue kiosks are listed but aren't counted.
  const hired = workers.filter((w) => !DESK_BY_ID.get(w.deskId)?.station).length;
  $('worker-count').textContent = hired ? String(hired) : '';
  $('workers-panel').classList.toggle('needs-you-panel', workers.some((w) => w.status === 'needs_input'));
}
