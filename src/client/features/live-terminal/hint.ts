import { tr } from '../../i18n';
import { h } from '../../ui/dom';
import './hint.css';

/**
 * How a terminal's window closes, on its title bar as one tag that reads「⌘ Esc 关闭」: the keys and what they do
 * together, so it isn't taken for two buttons (the ✕ beside it is the button). Esc alone where it closes the
 * window, as on a visitor's demo screen; everywhere else Esc is the pane's.
 */
export function closeHint(keys: '⌘ Esc' | 'Esc' = '⌘ Esc'): HTMLElement {
  return h('span.close-hint', { 'aria-hidden': 'true' }, h('kbd', {}, keys), tr('Close'));
}
