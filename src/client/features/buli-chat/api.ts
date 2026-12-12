// Asking the dog's model for an answer (POST /api/pets/buli/chat, server/buli-chat): what the boss said and the last
// few lines before it go in, its line comes back. When the model can't answer, the server says so with its sleepy
// line and `asleep`, still a 200; when the server can't be reached at all, the page has it doze off the same way.
import { BULI_ASLEEP, BULI_CHAT_PATH, type BuliReply } from '../../../shared/buli-chat';

export interface ChatLine {
  from: 'me' | 'buli';
  text: string;
}

/** How many lines before this one go with it. */
export const HISTORY_LINES = 6;
/** The server gives the model about 20 seconds; past this the page stops waiting. */
const GIVE_UP_MS = 25_000;

export async function askBuli(text: string, history: readonly ChatLine[]): Promise<BuliReply> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), GIVE_UP_MS);
  try {
    const res = await fetch(BULI_CHAT_PATH, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text, history: history.slice(-HISTORY_LINES) }),
      signal: stop.signal,
    });
    const r = (await res.json().catch(() => null)) as Partial<BuliReply> | null;
    if (res.ok && r && typeof r.reply === 'string' && r.reply) return { reply: r.reply, asleep: r.asleep === true };
  } catch {
    // unreachable, or no answer in time: it dozes off
  } finally {
    clearTimeout(timer);
  }
  return { ...BULI_ASLEEP };
}
