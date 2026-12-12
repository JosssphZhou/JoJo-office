import { tr, trf } from '../../i18n';
// The thanks wall's window: every project on the wall, a row each, which opens the project's page in a new tab.
import { h, openModal, type Modal } from '../../ui/dom';
import { icon } from '../../ui/kit';
import { THANKS, THANKS_URLS, type Thanks } from './list';
import './ui.css';

/** Opens a project's page in a new tab, with no link back to the office, and only the pages on the list. */
const openUrl = (url: string) => {
  if (THANKS_URLS.has(url)) window.open(url, '_blank', 'noopener');
};

function row(t: Thanks) {
  return h(
    'li',
    {},
    h(
      'button.thanks-row',
      { type: 'button', title: trf("Open {0}", t.url), onclick: () => openUrl(t.url) },
      h('span.thanks-main', {}, h('span.thanks-name', {}, h('b', {}, t.name), h('span.thanks-by', {}, t.by)), h('span.thanks-what', {}, t.what())),
      h('span.ui-tag', {}, t.license),
      h('span.go', {}, icon('external-link', { size: 14 })),
    ),
  );
}

/** The window E at the thanks wall opens. */
export function openThanks(): Modal {
  const el = h(
    'div.ui-window.thanks',
    { role: 'dialog', 'aria-label': tr("Thanks") },
    h('header.ui-titlebar', {}, icon('heart-handshake'), h('h2', {}, tr("Thanks"))),
    h('div.ui-body', {}, h('ul.thanks-rows', {}, ...THANKS.map(row))),
  );
  return openModal(el);
}
