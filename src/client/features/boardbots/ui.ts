import { tr, trf } from '../../i18n';
// The window a board robot opens: the floor's list, read from the server (/boardbots), as rows you click.
// Pull requests and issues open their page in the system browser; a task opens its employee's staff card.
import { BOARD_KIOSKS } from '../../../shared/board-kiosks';
import type { BotAnswer, BotBoard, BotChecks, BotIssue, BotKind, BotPull, BotTask } from '../../../shared/boardbots';
import { store } from '../../state';
import { h, openModal, timeAgo } from '../../ui/dom';
import { icon, type IconName } from '../../ui/kit';
import { stageText } from '../deliverables/logic';
import { botCopy, whyNot } from './copy';
import './ui.css';

/** How often an open window asks again. The server keeps a source for five minutes, so this costs a source nothing. */
const REFRESH_MS = 15_000;
/** The only places a row may send the browser. */
const OPENABLE = /^https:\/\/(github\.com|linear\.app)\//;

export interface BotWindowDeps {
  /** Opens an employee's staff card. */
  openCard(workerId: string): void;
  /** Where the page opens an address; the system browser, in a new tab, with no link back to the office. */
  openUrl?(url: string): void;
}

const openUrl = (url: string) => {
  if (OPENABLE.test(url)) window.open(url, '_blank', 'noopener');
};

const CHECKS: Record<Exclude<BotChecks, 'none'>, () => string> = {
  pass: () => tr("Checks passed"),
  fail: () => tr("Checks failed"),
  pending: () => tr("Checks running"),
};

function row(id: string, title: string, meta: (Node | string)[], tags: Node[], go: IconName, onclick: () => void, tooltip: string) {
  return h(
    'li',
    {},
    h(
      'button.bot-row',
      { type: 'button', title: tooltip, onclick },
      id ? h('span.id', {}, id) : '',
      h('span.bot-main', {}, h('div.bot-title', {}, title), h('div.bot-meta', {}, ...meta.filter((m) => m !== '').map((m) => (typeof m === 'string' ? h('span', {}, m) : m)))),
      ...tags,
      h('span.go', {}, icon(go, { size: 14 })),
    ),
  );
}

const tag = (text: string, tone = '') => h(`span.ui-tag${tone ? `.${tone}` : ''}`, {}, text);

const CHECK_TONE: Record<Exclude<BotChecks, 'none'>, string> = { pass: 'ok', fail: 'bad', pending: 'warn' };
const STAGE_TONE: Record<BotTask['stage'], string> = { working: 'info', blocked: 'bad', returned: 'ok', merged: '' };

function pullRow(p: BotPull, deps: Required<BotWindowDeps>) {
  return row(
    `#${p.number}`,
    p.title,
    [h('code', {}, p.branch), trf("by {0}", p.author), p.checks === 'none' ? '' : h('span.bot-check', {}, h('span', { class: `ui-dot ${CHECK_TONE[p.checks]}` }), CHECKS[p.checks]()), p.updatedAt ? timeAgo(p.updatedAt) : ''],
    p.draft ? [tag(tr("Draft"))] : [],
    'external-link',
    () => deps.openUrl(p.url),
    tr("Open on GitHub"),
  );
}

function issueRow(i: BotIssue, deps: Required<BotWindowDeps>, linear: boolean) {
  return row(
    i.id,
    i.title,
    [i.author ? trf("by {0}", i.author) : '', ...(i.labels ?? []), i.updatedAt ? timeAgo(i.updatedAt) : ''],
    [...(i.today ? [tag(tr("Today"), 'warn')] : []), ...(i.doing ? [tag(tr("In progress"), 'info')] : [])],
    'external-link',
    () => deps.openUrl(i.url),
    linear ? tr("Open in Linear") : tr("Open on GitHub"),
  );
}

function taskRow(t: BotTask, deps: Required<BotWindowDeps>, close: () => void) {
  return row(
    '',
    t.name,
    [trf("Employee: {0}", t.worker), t.startedAt ? trf("Started {0}", timeAgo(t.startedAt)) : ''],
    [tag(stageText(t.stage), STAGE_TONE[t.stage])],
    'chevron-right',
    () => (close(), deps.openCard(t.workerId)),
    tr("Open the employee’s staff card"),
  );
}

/** The line under the header: where the list comes from and how old it is, or why it is not shown. */
function sourceLine(b: BotAnswer): string {
  if (b.state !== 'ok') return '';
  const from = b.source === 'linear' ? `Linear\u2003${b.from}` : b.source === 'github' ? `GitHub\u2003${b.from}` : tr("Dispatch records");
  return b.readAt ? `${from}\u2003${trf("Updated {0}", timeAgo(b.readAt))}` : from;
}

const KIND_ICON: Record<BotKind, IconName> = { pulls: 'git-pull-request', issues: 'pin', queue: 'clipboard-list' };

export function openBotWindow(kind: BotKind, deps: BotWindowDeps) {
  const full: Required<BotWindowDeps> = { openUrl, ...deps };
  const copy = botCopy(kind);
  const body = h('div.ui-body', {}, h('p.bot-loading', {}, h('span.ui-spinner'), tr("Loading…")));
  const source = h('span.src');
  const el = h('div.ui-window.botlist', { role: 'dialog', 'aria-label': copy.title }, h('header.ui-titlebar', {}, icon(KIND_ICON[kind]), h('h2', {}, BOARD_KIOSKS ? copy.name : copy.title), source), body);
  let closed = false;
  let timer = 0;
  const modal = openModal(el, {
    doing: copy.title,
    onClose: () => {
      closed = true;
      window.clearInterval(timer);
    },
  });
  const close = () => modal.close();

  const draw = (b: BotAnswer) => {
    source.textContent = sourceLine(b);
    body.replaceChildren();
    if (b.state === 'unconnected') {
      body.append(h('div.bot-off', {}, h('b', {}, tr("Not connected")), h('span', {}, whyNot(b.why))));
      return;
    }
    if (b.state === 'failed') {
      body.append(h('div.bot-off', {}, h('b', {}, tr("Could not read the list")), b.error === 'rate-limit' ? h('span', {}, tr("The source is limiting requests")) : null));
      return;
    }
    if (b.stale) body.append(h('p.ui-note.bad', {}, b.error === 'rate-limit' ? trf("The source is limiting requests, so this is the list from {0}", timeAgo(b.readAt)) : trf("Could not refresh, so this is the list from {0}", timeAgo(b.readAt))));
    if (!b.rows.length) return void body.append(h('div.ui-empty', {}, copy.empty));
    const list = h('ul.bot-rows');
    if (kind === 'pulls') for (const p of (b as BotBoard<BotPull>).rows) list.append(pullRow(p, full));
    else if (kind === 'issues') for (const i of (b as BotBoard<BotIssue>).rows) list.append(issueRow(i, full, b.source === 'linear'));
    else for (const t of (b as BotBoard<BotTask>).rows) list.append(taskRow(t, full, close));
    body.append(list);
  };

  async function load() {
    const floor = store.floor;
    try {
      const res = await fetch(`/boardbots?floor=${encodeURIComponent(floor ?? '')}&kind=${kind}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(String(res.status));
      const answer = (await res.json()) as BotAnswer;
      if (!closed) draw(answer);
    } catch {
      if (!closed && !body.querySelector('.bot-rows')) draw({ state: 'failed', rows: [], readAt: 0, error: 'failed' });
    }
  }
  void load();
  timer = window.setInterval(() => {
    if (!document.hidden) void load();
  }, REFRESH_MS);
}
