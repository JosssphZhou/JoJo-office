import { tr } from '../../i18n';
// The pull request tag on a herdr employee's staff card: "PR #12 open", colored by where it stands; a click opens it on GitHub.
import type { WorkerInfo } from '../../../shared/protocol';
import { PR_ICON, prInk, prText } from '../../shared/pr-label';
import { h } from '../../ui/dom';
import { icon } from '../../ui/kit/icons';
import './pr-tag.css';

/** The only pages the tag opens: a pull request on github.com, whatever the server said. */
const PULL_URL = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+$/;

export const pullUrlOf = (w: Pick<WorkerInfo, 'pr'>): string | undefined => (w.pr?.state && PULL_URL.test(w.pr.url) ? w.pr.url : undefined);

export class PrTag {
  readonly el = h('button.staff-pr-tag.hidden', { type: 'button', title: tr("Open this pull request on GitHub") });
  private url: string | undefined;

  constructor() {
    this.el.addEventListener('click', () => this.url && window.open(this.url, '_blank', 'noopener'));
  }

  /** Shows the employee's pull request, or hides the tag when he has none. */
  update(w: WorkerInfo) {
    const pr = w.pr?.state ? { number: w.pr.number, state: w.pr.state, checks: w.pr.checks } : undefined;
    this.url = pr ? pullUrlOf(w) : undefined;
    this.el.classList.toggle('hidden', !this.url || !pr);
    if (!this.url || !pr) return;
    this.el.className = `staff-pr-tag ${pr.state}`;
    this.el.style.setProperty('--pr-ink', prInk(pr));
    this.el.replaceChildren(icon(PR_ICON[pr.state], { size: 14 }), h('span', {}, prText(pr)));
  }
}
