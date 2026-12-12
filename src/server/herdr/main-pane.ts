// One queue for all messages to the main conversation, identified again before every send.
import type { MailboxReply } from '../../shared/mailbox.js';
import type { Owl } from '../owl/index.js';
import type { HerdrAgent } from './mapping.js';
import { reply, type DeskHost } from './desk.js';

export type MainPaneSender = (text: string) => Promise<MailboxReply>;

export async function sendIntoPane(host: DeskHost, pane: string | undefined, text: string): Promise<MailboxReply> {
  if (!pane) return { ok: false, error: 'nomain' };
  try {
    const r = await reply(host, pane, text, [...text].length);
    if (!r.ok) return { ok: false, error: 'failed' };
    return r.confirmed ? { ok: true } : { ok: true, unconfirmed: true };
  } catch {
    return { ok: false, error: 'failed' };
  }
}

export function mainPaneSender(host: DeskHost, owl: Pick<Owl, 'mainPane'>, running = () => true): MainPaneSender {
  let pending: Promise<unknown> = Promise.resolve();
  return function sendToMainPane(text) {
    const result = pending.then(async () => {
      if (!running()) return { ok: false, error: 'nomain' } as MailboxReply;
      let main: string | undefined;
      try {
        const agents: unknown = JSON.parse(await host.read(['agent', 'list']))?.result?.agents;
        if (Array.isArray(agents) && agents.every(a => a && typeof a.pane_id === 'string')) {
          main = await owl.mainPane(agents as HerdrAgent[], true);
        }
      } catch { /* No current identification means no write. */ }
      return sendIntoPane(host, running() ? main : undefined, text);
    });
    pending = result.catch(() => {});
    return result;
  };
}
