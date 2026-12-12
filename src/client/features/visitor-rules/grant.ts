/**
 * The boss's switch, in the people list, to let a visitor look at the employees' terminals (read
 * only: a visitor never types into one). Only the boss and admins see it, and only next to someone
 * the office says is a visitor; the server takes it from nobody else (visitor.grant).
 */
import { tr } from '../../i18n';
import type { PeerInfo } from '../../../shared/protocol';
import type { VisitorRulesClientMsg } from '../../../shared/visitor-rules';
import { visiting } from '../../shared/visitor';
import { store } from '../../state';
import { h } from '../../ui/dom';

let send: ((m: VisitorRulesClientMsg) => void) | null = null;

/** How the switch reaches the office (installVisitorRules sets it). */
export function setGrantSender(fn: (m: VisitorRulesClientMsg) => void) {
  send = fn;
}

/** Whether you may let a visitor look at the terminals: the office says so (the boss, or an admin). */
export function canGrant(): boolean {
  return !visiting() && store.me.canGrantTerminals === true;
}

/** The switch for `p`, or nothing: they're not a visitor, it's you, or it isn't yours to give. */
export function grantSwitch(p: PeerInfo): HTMLElement | null {
  const v = p.visitor;
  if (!v || p.id === store.you || !canGrant()) return null;
  const label = tr('Can see terminals');
  const sw = h('button.ui-switch.grant-switch', { type: 'button', role: 'switch', 'aria-checked': String(v.terminals), 'aria-label': label, title: label });
  sw.addEventListener('click', (e) => {
    // The row walks you over to them; the switch doesn't.
    e.stopPropagation();
    const on = sw.getAttribute('aria-checked') !== 'true';
    sw.setAttribute('aria-checked', String(on));
    send?.({ t: 'visitor.grant', visitor: p.id, terminals: on });
  });
  return sw;
}
