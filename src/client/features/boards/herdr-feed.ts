// What the PR board and the issues board on the wall show in a herdr floor. There the office has no GitHub
// connection of its own (the server's `gh` calls fail with "This folder isn't a git repository"), so the walls
// read the board robots' list instead: GET /boardbots (server/boardbots), which has the floor project's real
// pull requests and issues. Unavailable or empty feeds leave the wall blank; the board window retains errors.
import type { GhIssue, GhPull, GhState } from '../../../shared/protocol';
import type { BotAnswer, BotIssue, BotKind, BotPull } from '../../../shared/boardbots';
import { tr } from '../../i18n';
import { observerFloor } from '../../shared/hiring';
import { store } from '../../state';
import { whyNot } from '../boardbots/copy';

/** How often the wall asks again. The server keeps each source for five minutes, so this costs a source nothing. */
const REFRESH_MS = 60_000;

type Feed<T> = { state(): GhState<T> | undefined };

const when = (iso: string) => (iso ? Date.parse(iso) || 0 : 0);

const pullOf = (p: BotPull): GhPull => ({
  number: p.number, title: p.title, state: 'OPEN', isDraft: p.draft, url: p.url, author: p.author, labels: [], reviewDecision: '',
  headRefName: p.branch, baseRefName: '', createdAt: p.updatedAt, updatedAt: p.updatedAt, additions: 0, deletions: 0, checks: p.checks, body: '', closes: [],
});

/** A Linear issue's id is `JOS-34`: its number is what the note is keyed and numbered by. */
const issueOf = (i: BotIssue, at: number): GhIssue => ({
  number: Number(/(\d+)\D*$/.exec(i.id)?.[1] ?? at + 1), title: i.title, state: 'OPEN', url: i.url, author: i.author ?? '',
  labels: (i.labels ?? []).map((name) => ({ name, color: '#8d99ae' })), assignees: [], createdAt: i.updatedAt, updatedAt: i.updatedAt, body: '', comments: 0,
});

function stateOf<T>(a: BotAnswer, make: (row: never, at: number) => T): GhState<T> {
  if (a.state === 'unconnected') return { items: [], error: whyNot(a.why), fetchedAt: Date.now(), loading: false };
  if (a.state === 'failed') return { items: [], error: tr("Could not read the list"), fetchedAt: Date.now(), loading: false };
  return { items: (a.rows as never[]).map(make), fetchedAt: a.readAt || Date.now(), loading: false };
}

/** The board's list from the robots, or undefined when this floor is not a herdr floor (the board then shows the office's own). `changed` is called when it has something new to draw. */
export function boardFeed(kind: Extract<BotKind, 'pulls'>, changed: () => void): Feed<GhPull>;
export function boardFeed(kind: Extract<BotKind, 'issues'>, changed: () => void): Feed<GhIssue>;
export function boardFeed(kind: 'pulls' | 'issues', changed: () => void): Feed<GhPull> | Feed<GhIssue> {
  let answer: GhState<GhPull | GhIssue> | undefined;
  let floor = '';
  async function load() {
    if (!observerFloor()) {
      if (answer) {
        answer = undefined;
        changed();
      }
      return;
    }
    const asked = store.floor ?? '';
    if (asked !== floor) {
      floor = asked;
      answer = undefined;
    }
    try {
      const res = await fetch(`/boardbots?floor=${encodeURIComponent(asked)}&kind=${kind}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(String(res.status));
      const got = (await res.json()) as BotAnswer;
      if (asked !== (store.floor ?? '')) return;
      answer = kind === 'pulls' ? stateOf<GhPull>(got, pullOf as never) : stateOf<GhIssue>(got, issueOf as never);
    } catch {
      if (asked !== (store.floor ?? '')) return;
      answer = { items: [], error: tr("Could not read the list"), fetchedAt: Date.now(), loading: false };
    }
    changed();
  }
  store.on('floor', () => void load());
  store.on('floors', () => void load());
  window.setInterval(() => {
    if (!document.hidden) void load();
  }, REFRESH_MS);
  void load();
  return {
    state: () => (observerFloor() ? (answer ?? { items: [], fetchedAt: 0, loading: true }) : undefined),
  } as Feed<GhPull> | Feed<GhIssue>;
}
