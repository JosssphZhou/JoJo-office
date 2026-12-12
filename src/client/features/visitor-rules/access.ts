/**
 * Whether this page may look at the employees' terminals: anyone but a visitor, and a visitor the boss
 * has let look (the switch in the people list, see grant.ts). The server decides; this only keeps the
 * page from asking by itself for what it would be refused, and walked out for: the laptops' screens it
 * streams while they're in view (features/live-terminal).
 */
import { visiting } from '../../shared/visitor';
import { store } from '../../state';

export function mayReadTerminals(): boolean {
  if (!visiting() && store.me.visitor !== true) return true;
  return store.peers.get(store.you)?.visitor?.terminals === true;
}
