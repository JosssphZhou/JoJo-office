import { tr } from '../i18n';
import type { ServerMsg } from '../../shared/protocol';
import { h, openModal, toast, type Modal } from './dom';

export type { TerminalFind } from './terminal';
type TerminalModule = typeof import('./terminal');
let terminal: TerminalModule | undefined;
let loading: Promise<TerminalModule> | undefined;
let pending: Modal | undefined;
const openers: ((...args: Parameters<TerminalModule['openTerminal']>) => boolean)[] = [];
/** Feature-owned terminal adapters, checked before loading the native PTY window. */
export function registerTerminalOpener(open: (typeof openers)[number]) { openers.push(open); }

export function openTerminal(...args: Parameters<TerminalModule['openTerminal']>): void {
  if (openers.some(open => open(...args))) return;
  if (terminal) { terminal.openTerminal(...args); return; }
  pending?.close();
  let cancelled = false;
  const modal = openModal(h('div.modal', { role: 'dialog', 'aria-label': tr('Loading…') }, h('p', {}, tr('Loading…'))), {
    onClose: () => { cancelled = true; if (pending === modal) pending = undefined; },
  });
  pending = modal;
  loading ??= import('./terminal').then(module => (terminal = module)).catch(error => { loading = undefined; throw error; });
  void loading.then(module => {
    if (cancelled) return;
    module.openTerminal(...args);
    modal.close();
  }).catch(() => {
    if (cancelled) return;
    modal.close();
    toast(tr('The terminal could not load. Please try again.'), 'warn');
  });
}

export function openTerminalFor(): string | null { return terminal?.openTerminalFor() ?? null; }
export function routeTerminalMessage(msg: ServerMsg): void { terminal?.routeTerminalMessage(msg); }
