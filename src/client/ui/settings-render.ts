import { TERMINAL_MODE } from '../render-policy';
import { tr } from '../i18n';
import { h } from './dom';

/** This browser's rendering preference is encoded in the URL, never sent as office configuration. */
export function renderSetting(): HTMLElement {
  const toggle = h('button.ui-switch', {
    type: 'button', role: 'switch', 'aria-checked': String(TERMINAL_MODE),
    'aria-label': tr('Terminal browser mode'),
    onclick: () => {
      const url = new URL(location.href);
      url.searchParams.set('tb', TERMINAL_MODE ? '0' : '1');
      location.assign(url.href);
    },
  });
  return h('div', {}, h('div.ui-field-row', {}, toggle));
}
