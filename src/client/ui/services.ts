import { tr, trf } from '../i18n';
import './services.css';
import type { ServiceInfo, ServicesState } from '../../shared/protocol';
import { store } from '../state';
import { h, openModal, timeAgo } from './dom';
import { copy, copyButton, guessOs, openCommand, OS_LABEL, type Os } from './team';
import { observing } from '../shared/hiring';
import { localServiceUrl, openLocalServices } from './services-local';

/** Whether this page came over the office's Tailscale network, where every server has its own link. */
function onTailnet(s: ServicesState): boolean {
  return !!s.tailnet && location.hostname === s.tailnet;
}

export function serviceUrl(port: number, s = store.services): string {
  // Watching herdr, the servers are on this computer, at the address each one listens on.
  const local = observing() ? s.items.find((i) => i.port === port) : undefined;
  if (local) return localServiceUrl(local);
  // Tailscale Serve points <office>.ts.net:<port> at the office, which relays it by the port.
  if (onTailnet(s)) return `https://${s.tailnet}:${port}`;
  // The tunnel lands on the office's own port, so it speaks whatever the office speaks.
  return `${location.protocol}//localhost:${port}`;
}

/**
 * One command that tunnels localhost:<port> to the office, which relays it to the worker's
 * server, and opens it once the tunnel is up. It uses the same SSH access as the office itself.
 */
export function serviceTunnel(s: ServicesState, port: number, os: Os): string {
  const open = openCommand(serviceUrl(port), os);
  return `ssh -N -o ExitOnForwardFailure=yes -o PermitLocalCommand=yes -o LocalCommand="${open}" -L ${port}:localhost:${s.port} ${s.ssh ?? 'you@your-server'}`;
}

/**
 * The command that opens every worker's server on someone's own computer by itself, as each one
 * starts (`agent-office tunnel`, src/server/tunnel/). It reaches the office the way this page did.
 */
export function autoTunnel(origin = location.origin): string {
  return origin === 'http://localhost:4600' ? 'agent-office tunnel' : `agent-office tunnel ${origin}`;
}

/** Whether the office is likely on another machine than this browser, so its workers' ports aren't already here. */
function elsewhere(s: ServicesState): boolean {
  return !!s.ssh || !/^(?:localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
}

function describe(svc: ServiceInfo): { who: string; color: string; branch?: string } {
  const w = store.workers.get(svc.workerId);
  return { who: w?.name ?? tr("A worker"), color: w?.color ?? '#8d99ae', branch: w?.worktree?.branch };
}

export function openServices() {
  if (observing()) return void openLocalServices();
  let os = guessOs();
  let picked: number | null = null;
  let copied: number | null = null;
  const body = h('div.body.team.services');
  const close = h('button.btn.close', { 'aria-label': tr("Close") }, '✕');
  const tabs = h('div.os-tabs');
  const el = h(
    'div.modal',
    { role: 'dialog', 'aria-label': tr("Services"), style: 'width:min(760px,100%)' },
    h('header', {}, h('h2', {}, tr("🌐 Services")), tabs, close),
    body,
  );

  const pick = async (svc: ServiceInfo) => {
    const s = store.services;
    picked = svc.port;
    copied = (await copy(onTailnet(s) ? serviceUrl(svc.port) : serviceTunnel(s, svc.port, os))) ? svc.port : null;
    render();
  };

  const render = () => {
    const s = store.services;
    const direct = onTailnet(s);
    tabs.replaceChildren(
      ...(direct ? [] : (Object.keys(OS_LABEL) as Os[])).map((o) =>
        h('button.btn', { type: 'button', class: o === os ? 'on' : '', onclick: () => ((os = o), (copied = null), render()) }, OS_LABEL[o]),
      ),
    );
    body.replaceChildren();
    if (!direct && elsewhere(s)) {
      body.append(
        h(
          'div.svc-auto',
          {},
          h('p', {}, tr("⚡ Open them all, by themselves")),
          h(
            'p.note',
            {},
            tr("Run this on your computer and leave it running. Every server a worker starts opens on the same port there ("),
            h('code', {}, 'localhost:5173'),
            tr(" is the worker’s), and closes when the worker stops it. It needs the "),
            h('code', {}, 'agent-office'),
            tr(" command on your computer: the install line in the README."),
          ),
          h('div.cmd', {}, h('pre', {}, autoTunnel()), copyButton(tr("Copy"), () => autoTunnel())),
        ),
      );
    }
    if (!s.items.length) {
      body.append(
        h(
          'div.svc-empty',
          {},
          h('p', {}, tr("Nothing running yet.")),
        ),
      );
      return;
    }
    const list = h('ul.svc-list');
    for (const svc of s.items) {
      const { who, color, branch } = describe(svc);
      const on = picked === svc.port;
      const title = direct ? trf("Open {0}", serviceUrl(svc.port)) : trf("Open {0} (needs the tunnel, unless the office runs on this computer)", serviceUrl(svc.port));
      const open = h('a.btn', { href: serviceUrl(svc.port), target: '_blank', rel: 'noopener', title }, tr("Open ↗"));
      open.addEventListener('click', (e) => e.stopPropagation());
      const li = h(
        'li',
        { class: on ? 'on' : '', tabindex: 0, role: 'button', title: direct ? tr("Copy the link") : tr("Copy the tunnel command") },
        h('span.dot', { style: `background:${color}` }),
        h(
          'div.svc-main',
          {},
          h('div.svc-title', {}, svc.title || svc.command),
          h('div.svc-meta', {}, [who, branch ? `🌿 ${branch}` : '', svc.title ? svc.command : '', trf("started {0}", timeAgo(svc.since))].filter(Boolean).join('\u2003')),
        ),
        h('span.svc-port', {}, `:${svc.port}`),
        open,
      );
      li.addEventListener('click', () => void pick(svc));
      li.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          void pick(svc);
        }
      });
      list.append(li);
    }
    body.append(list);

    const svc = s.items.find((i) => i.port === picked);
    if (svc && direct) {
      body.append(
        copied === svc.port
          ? h('p.team-status.ok', {}, trf("✅ Copied {0}. Anyone on the network who's signed in to the office can open it.", serviceUrl(svc.port)))
          : h('p.team-status', {}, trf("The link for :{0}: {1}", svc.port, serviceUrl(svc.port))),
      );
    } else if (svc) {
      const cmd = serviceTunnel(s, svc.port, os);
      body.append(
        copied === svc.port
          ? h('p.team-status.ok', {}, trf("✅ Copied. Paste it in a terminal: it opens {0} once the tunnel is up.", serviceUrl(svc.port)))
          : h('p.team-status', {}, trf("The command for :{0} — run it in a terminal, and it opens {1}.", svc.port, serviceUrl(svc.port))),
        h('div.cmd', {}, h('pre', {}, cmd), copyButton(tr("Copy"), () => cmd)),
      );
    } else if (picked !== null) {
      body.append(h('p.team-status.error', {}, trf("The server on :{0} stopped.", picked)));
    }
  };

  const unsubs = [store.on('services', render), store.on('workers', render)];
  // Keeps "up 5m" fresh.
  const tick = setInterval(render, 30_000);
  const modal = openModal(el, {
    doing: tr("🌐 at the services board"),
    onClose: () => {
      unsubs.forEach((u) => u());
      clearInterval(tick);
    },
  });
  close.addEventListener('click', () => modal.close());
  render();
}
