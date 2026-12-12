// Who the people list shows: one row a person, not one a connection. The office gives every open page
// its own peer (shared/protocol/presence.ts), so the same person in two tabs, or on the desktop client and
// a phone, arrives twice under the same saved name. Only the list is merged: the server still sees each
// connection as it is, with its own rights.
import { tr } from '../i18n';
import type { PeerInfo } from '../../shared/protocol';

export interface PeopleRow {
  /** The connection the row stands for: yours if one of them is you, else one on your floor, else the first. */
  peer: PeerInfo;
  /** Every connection merged into the row. */
  ids: string[];
}

/**
 * Connections that are the same person: the same name, and the same kind of way in. A visitor, or a
 * page with no account, never joins a row with someone signed in under the same name, so nobody shows
 * up as the boss by typing his name.
 */
const personOf = (p: PeerInfo): string => `${p.name.trim()}\n${p.visitor ? 'visitor' : ''}\n${p.account ? 'account' : ''}`;

/** The people list's rows, yourself first and then by name. `near` says who is on your floor. */
export function peopleRows(peers: Iterable<PeerInfo>, you: string, near: (p: PeerInfo) => boolean = () => false): PeopleRow[] {
  const rows = new Map<string, PeopleRow>();
  for (const p of peers) {
    const key = personOf(p);
    const row = rows.get(key);
    if (!row) rows.set(key, { peer: p, ids: [p.id] });
    else {
      row.ids.push(p.id);
      const better = p.id === you || (row.peer.id !== you && near(p) && !near(row.peer));
      if (better) row.peer = p;
    }
  }
  return [...rows.values()].sort((a, b) => (a.ids.includes(you) ? -1 : b.ids.includes(you) ? 1 : a.peer.name.localeCompare(b.peer.name)));
}

/** A name as the page shows it: the stand-in names the office hands out ('Guest', 'Guest 3fa') in the page's language. */
export function displayName(name: string): string {
  const guest = /^Guest( [0-9a-f]{3})?$/.exec(name);
  return guest ? `${tr('Guest')}${guest[1] ?? ''}` : name;
}
