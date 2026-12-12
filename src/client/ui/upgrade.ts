import { tr, trf } from '../i18n';
import './upgrade.css';
import type { UpgradeState, VersionInfo } from '../../shared/protocol';
import type { Net } from '../net';
import { store } from '../state';
import { closeAllModals, h, openModal, timeAgo, type Modal } from './dom';

const version = (v: VersionInfo) => h('span.version', {}, h('code', {}, v.sha), ' ', v.subject, h('small', {}, `\u2003${timeAgo(v.date)}`));

/** The ⬆️ panel: what's running, what's new upstream, and the button to upgrade. */
export function openUpgrade(net: Net) {
  const body = h('div.body.upgrade');
  const close = h('button.btn.close', { 'aria-label': tr("Close") }, '✕');
  const recheck = h('button.btn', { type: 'button', onclick: () => net.send({ t: 'upgrade.check' }) }, tr("🔄 Check again"));
  const go = h('button.btn.primary', { type: 'button', onclick: () => net.send({ t: 'upgrade.start' }) }, tr("⬆️ Upgrade now"));
  const el = h(
    'div.modal',
    { role: 'dialog', 'aria-label': tr("Upgrade the office"), style: 'width:min(620px,100%)' },
    h('header', {}, h('h2', {}, tr("⬆️ Upgrade the office")), close),
    body,
    h('footer', {}, h('span.grow', {}), recheck, go),
  );

  const render = () => {
    const u = store.upgrade;
    body.replaceChildren();
    if (u.current) body.append(h('label', {}, tr("Running now")), version(u.current));
    const busy = u.phase === 'building' || u.phase === 'restarting';
    recheck.disabled = !!u.checking || busy;
    go.disabled = !u.latest || !!u.checking || busy;

    if (u.phase === 'building') {
      body.append(h('p.upgrade-status.busy', {}, h('span.spinner'), trf("Building {0}{1}", u.latest?.sha ?? tr("the new version"), u.by ? trf(" (started by {0})", u.by) : '')));
    } else if (u.phase === 'failed' && u.error) {
      body.append(h('pre.upgrade-error', {}, u.error));
    }
    if (u.checking) body.append(h('p.upgrade-status.busy', {}, h('span.spinner'), tr("Checking GitHub for changes…")));
    else if (u.error && u.phase !== 'failed') body.append(h('p.upgrade-status.error', {}, u.error));
    else if (!u.latest && u.checkedAt) body.append(h('p.upgrade-status.ok', {}, trf("✅ Up to date (checked {0})", timeAgo(u.checkedAt))));

    if (u.latest) {
      const n = u.behind ?? u.changes?.length ?? 0;
      const shown = u.changes?.length ?? 0;
      body.append(
        h('label', { style: 'margin-top:14px' }, trf("New: {0} change{1}", n >= 50 ? '50+' : n, n === 1 ? '' : 's')),
        h('ul.changes', {}, ...(u.changes ?? []).map((c) => h('li', {}, h('code', {}, c.sha), ' ', c.subject))),
      );
      if (n > shown) body.append(h('p.note', {}, trf("…and {0}", n >= 50 ? 'more' : trf("{0} more", n - shown))));
    }
  };

  const unsub = store.on('upgrade', render);
  const unsubWorkers = store.on('workers', render);
  const modal = openModal(el, {
    onClose: () => {
      unsub();
      unsubWorkers();
    },
  });
  close.addEventListener('click', () => modal.close());
  render();
  net.send({ t: 'upgrade.check' });
}

// --- Restart: a modal saying so, then a reload onto the new version ------------------------------

let restartModal: Modal | null = null;
/** The office said it's restarting: this page reloads when it's back, whether or not the window is still up. */
let restartPending = false;

export const restarting = () => restartPending;
let restartBody: HTMLElement | null = null;
let slowTimer: ReturnType<typeof setTimeout> | undefined;

function restartDialog(title: string, ...content: (Node | string)[]) {
  if (!restartModal) {
    closeAllModals();
    restartBody = h('div.body');
    const el = h('div.modal.restart', { role: 'alertdialog', 'aria-label': tr("The office is upgrading") }, h('header', {}, h('h2', {})), restartBody);
    // Closing it only hides it: the reload still comes once the office is back.
    restartModal = openModal(el, {
      backdropCloses: false,
      onClose: () => {
        restartModal = null;
        restartBody = null;
      },
    });
  }
  restartModal.el.querySelector('h2')!.textContent = title;
  restartBody!.replaceChildren(...content);
}

/** The server said it's about to restart into a new version. */
export function showRestarting(u: UpgradeState, net: Net) {
  net.expectRestart();
  restartPending = true;
  restartDialog(
    tr("🛠️ Upgrading the office"),
    h('div.restart-art', {}, '🏗️'),
    h('p', {}, trf("{0} the office{1}.", u.by ? `${u.by} is upgrading` : tr("Upgrading"), u.latest ? trf(" to {0}: “{1}”", u.latest.sha, u.latest.subject) : '')),
    h('p.upgrade-status.busy', {}, h('span.spinner'), tr("Restarting…")),
  );
  clearTimeout(slowTimer);
  slowTimer = setTimeout(
    () =>
      restartBody?.append(
        h('p.note', {}, tr("This is taking longer than usual. "), h('button.btn', { type: 'button', onclick: () => location.reload() }, tr("Try reloading"))),
      ),
    3 * 60_000,
  );
}

/** Reconnected to a different version than this page was loaded from: load the new client. */
export function showUpgraded(u: UpgradeState) {
  clearTimeout(slowTimer);
  const v = u.current;
  restartDialog(
    tr("✨ The office has been upgraded"),
    h('div.restart-art', {}, '🎉'),
    v ? h('p', {}, tr("Now running "), h('code', {}, v.sha), `: “${v.subject}”`) : h('p', {}, tr("A new version is running.")),
    h('p.upgrade-status.ok', {}, h('span.spinner'), tr("Loading the new version…")),
  );
  setTimeout(() => location.reload(), 2500);
}
