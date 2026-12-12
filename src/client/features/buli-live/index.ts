// Once Buli has heard its name (buli-voice), the conversation can go to Gemini Live: the boss's voice streams to
// Google from this page and Buli answers in its bubble, in words only: it makes no sound. The office only hands out a one-use token
// and runs the dog over when the model asks; the key never reaches the page. When there is no key, no token or no
// connection, `open` gives nothing back and buli-voice keeps talking the old way (local dictation and Haiku).
import type { Ctx } from '../../core/context';
import { store } from '../../state';
import { BULI_LIVE_PATH, type BuliLiveAnswer } from '../../../shared/buli-live';
import { openLiveSession, type LiveHandlers, type LiveSession } from './session';

export type { LiveSession };

const post = async (action: 'token' | 'come') => {
  const res = await fetch(BULI_LIVE_PATH, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, peer: store.you }) });
  if (!res.ok) throw new Error('unavailable');
  return res.json();
};

export function installBuliLive(_ctx: Ctx) {
  return {
    /** A session, or undefined when Live can't be had now. */
    async open(h: Omit<LiveHandlers, 'come'>): Promise<LiveSession | undefined> {
      try {
        const r = await post('token') as BuliLiveAnswer;
        if (!r.ready) return undefined;
        return await openLiveSession(r.token, { ...h, come: async () => (await post('come')).came === true });
      } catch { return undefined; }
    },
  };
}
