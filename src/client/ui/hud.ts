import { tr } from '../i18n';
import './hud.css';
import { h, openModal } from './dom';
import { helpRows, VISITOR_HELP_ROWS, type HelpKey } from './help';
import { icon } from './kit';
import { observing } from '../shared/hiring';
import { visiting } from '../shared/visitor';

/** The left of a row: keys as small key caps, or an icon in its block. */
function helpKey(key: HelpKey): HTMLElement {
  if (typeof key !== 'string') return h('span.help-key.ui-iconblock', {}, icon(key.icon));
  return h('span.help-key', {}, h('kbd.ui-kbd', {}, key));
}

export function openHelp() {
  const el = h(
    'div.ui-window.help',
    { role: 'dialog', 'aria-label': tr("Controls") },
    h('header.ui-titlebar', {}, icon('keyboard', { size: 18 }), h('h2', {}, tr("Controls"))),
    // A visitor's list leaves out everything that starts, changes or types into something (ui/help.ts).
    h('div.body.ui-body.ui-scroll', {}, h('div.help-grid', {}, ...(visiting() ? VISITOR_HELP_ROWS : helpRows().filter(([k]) => k !== 'F' || !observing())).flatMap(([k, v]) => [helpKey(k), h('span.help-text', {}, v)]))),
  );
  openModal(el);
}
