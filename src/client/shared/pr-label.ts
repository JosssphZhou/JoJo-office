import { tr, trf } from '../i18n';
// How a worker's pull request is worded and colored, over its head and on its staff card: "PR #12 open", green.
import type { DeskPrChecks, DeskPrState } from '../../shared/protocol';
import type { IconName } from '../ui/kit/icons';

interface Shown {
  state: DeskPrState;
  number: number;
  checks?: DeskPrChecks;
}

/** GitHub's colors: open green, draft grey, merged purple, closed red. */
export const PR_INK: Record<DeskPrState, string> = { open: '#2da44e', draft: '#6e7781', merged: '#9d4edd', closed: '#cf222e' };
export const PR_ICON: Record<DeskPrState, IconName> = { open: 'git-pull-request', draft: 'git-pull-request', merged: 'git-merge', closed: 'circle-x' };

/** The color of a pull request's pill: its state's, and red while an open one's checks fail. */
export const prInk = (pr: Shown): string => (pr.checks === 'fail' && (pr.state === 'open' || pr.state === 'draft') ? PR_INK.closed : PR_INK[pr.state]);

/** Where its checks stand, in words (nothing for a pull request that has none, or one that is over). */
export function checksText(pr: Shown): string {
  if (pr.state !== 'open' && pr.state !== 'draft') return '';
  return pr.checks === 'pass' ? tr("checks passing") : pr.checks === 'fail' ? tr("checks failing") : pr.checks === 'pending' ? tr("checks running") : '';
}

/** "PR #12 open": the state alone, short enough for a pill. */
export function prState(pr: Shown): string {
  const text = pr.state === 'open' ? "PR #{0} open" : pr.state === 'draft' ? "PR #{0} draft" : pr.state === 'merged' ? "PR #{0} merged" : "PR #{0} closed";
  return trf(text, pr.number);
}

/** "PR #12 open, checks failing": what a pill says. */
export const prText = (pr: Shown): string => [prState(pr), checksText(pr)].filter(Boolean).join('\u2003');
