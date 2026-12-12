import { tr } from '../../i18n';
import { h, openModal, toast } from '../../ui/dom';

declare global {
  interface Window {
    officeScreenCapture?: { status(): Promise<string>; openSettings(): Promise<void> };
  }
}

/** Browser cancellation stays quiet; a desktop OS denial has a way to recover. */
export async function screenPermission(): Promise<boolean> {
  const host = window.officeScreenCapture;
  if (!host) return true;
  let status: string;
  try { status = await host.status(); }
  catch { toast(tr('Screen sharing unavailable'), 'warn'); return false; }
  if (status !== 'denied' && status !== 'restricted') return true;
  const close = h('button.btn.close', { 'aria-label': tr('Close') }, '✕');
  const settings = h('button.ui-btn.primary', {}, tr('Open System Settings'));
  const el = h('div.modal.ui-window', { role: 'dialog', 'aria-label': tr('Screen recording permission') },
    h('header', {}, h('h2', {}, tr('Screen recording permission')), close),
    h('footer', {}, settings));
  const modal = openModal(el);
  close.addEventListener('click', () => modal.close());
  settings.addEventListener('click', () => void host.openSettings().catch(() => toast(tr('System Settings unavailable'), 'warn')));
  return false;
}
