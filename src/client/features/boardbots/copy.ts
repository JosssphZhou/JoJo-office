// What the three board robots say, apart from the page: their names, the bubble over each, and what a
// list says when it has nothing or no source.
import type { BotKind, NotConnected } from '../../../shared/boardbots';
import { tr } from '../../i18n';

export interface BotCopy {
  /** The tag over its head. */
  name: string;
  /** The bubble over its head. */
  bubble: string;
  /** The list's own title, and what it says when empty. */
  title: string;
  empty: string;
}

export function botCopy(kind: BotKind): BotCopy {
  switch (kind) {
    case 'pulls':
      return {
        name: tr("PR robot"),
        bubble: tr("Open pull requests"),
        title: tr("Open pull requests"),
        empty: tr("This project has no open pull requests"),
      };
    case 'issues':
      return {
        name: tr("Issues robot"),
        bubble: tr("Open issues"),
        title: tr("Open issues"),
        empty: tr("Nothing open here"),
      };
    case 'queue':
      return {
        name: tr("Task queue robot"),
        bubble: tr("Tasks being dispatched"),
        title: tr("Tasks being dispatched"),
        empty: tr("No tasks on this floor"),
      };
  }
}

/** Why a robot has no source, in words. */
export function whyNot(why: NotConnected | undefined): string {
  switch (why) {
    case 'no-repo': return tr("This floor’s project has no GitHub repository");
    case 'no-gh': return tr("gh is not installed on the office’s computer");
    case 'gh-signed-out': return tr("gh is not signed in to GitHub on the office’s computer");
    case 'no-dispatch': return tr("The office has no dispatch records set up");
    default: return tr("This floor is not a herdr project floor");
  }
}
