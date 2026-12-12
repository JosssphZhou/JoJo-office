import type { PingEvent } from '../../../shared/ping';
import { PING_LIFE_MS } from '../../../shared/ping';
import { pingPrefs } from '../ping-prefs';
import type { Slice, Store } from '../store';

declare module '../store' {
  interface Store {
    /** The pings on the floor you're on that are still showing (see features/ping), oldest first. Empty with pings off. */
    pings: { ping: PingEvent; at: number }[];
  }
  interface Topics {
    /** A ping landed: the last of `pings`. */
    ping: true;
  }
}

/** Forgets the pings that have had their time. */
function prune(s: Store, now: number) {
  while (s.pings.length && now - s.pings[0].at > PING_LIFE_MS) s.pings.shift();
}

export const ping: Slice = {
  init(s) {
    s.pings = [];
  },
  on: {
    ping(s, m) {
      // With pings off you don't see them (see state/ping-prefs.ts).
      if (!pingPrefs().show) return [];
      const now = performance.now();
      prune(s, now);
      s.pings.push({ ping: m, at: now });
      return ['ping'];
    },
  },
  enter(s) {
    // Another floor's pings stay there.
    s.pings = [];
    return [];
  },
};
