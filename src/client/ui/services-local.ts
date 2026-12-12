import { tr, trf } from '../i18n';
import './services-local.css';
import type { ServiceInfo } from '../../shared/protocol';
import { store } from '../state';
import { h, openModal } from './dom';
import { icon, withIcon } from './kit';

// The Services window of a view-only office (watching herdr): the web servers running in this floor's project
// folders. The office is on the same computer as the servers, so a row is a plain link to the port there.

/** Where to open a server, on this computer: the address it listens on (a server on ::1 isn't on 127.0.0.1). */
export function localServiceUrl(svc: Pick<ServiceInfo, 'host' | 'port'>): string {
  const host = svc.host.includes(':') ? `[${svc.host}]` : svc.host;
  return `http://${host}:${svc.port}`;
}

export function openLocalServices() {
  const body = h('div.ui-body');
  const el = h(
    'div.ui-window.services-local',
    { role: 'dialog', 'aria-label': tr("Services") },
    h('header.ui-titlebar', {}, icon('globe'), h('h2', {}, tr("Services"))),
    body,
  );

  const render = () => {
    const items = store.services.items;
    if (!items.length) {
      body.replaceChildren(h('div.ui-empty', {}, h('p', {}, tr("No web servers running"))));
      return;
    }
    const rows = items.map((svc) => {
      const url = localServiceUrl(svc);
      const meta = [svc.title ? svc.command : '', svc.cwd].filter(Boolean).join('\u2003');
      return h(
        'li',
        {},
        h(
          'a.ui-row.sl-row',
          { href: url, target: '_blank', rel: 'noopener', title: trf("Open {0}", url) },
          h('span.sl-main', {}, h('span.sl-title', {}, svc.title || svc.command), meta ? h('span.sl-meta', {}, meta) : ''),
          h('span.meta.sl-port', {}, `:${svc.port}`),
          icon('external-link', { size: 14 }),
        ),
      );
    });
    body.replaceChildren(h('p.ui-note.sl-intro', {}, ...withIcon('folder', tr("Web servers running in this project’s folders"))), h('ul.sl-list', {}, ...rows));
  };

  const unsub = store.on('services', render);
  const modal = openModal(el, { doing: tr("🌐 at the services board"), onClose: unsub });
  render();
  return modal;
}
