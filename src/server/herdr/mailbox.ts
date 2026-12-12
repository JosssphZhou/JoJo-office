// The letter slot validates and prefixes letters; all main-pane messages share one send queue.
import { cleanLetter, letterLength, LETTER_PREFIX, MAX_LETTER, type MailboxReply } from '../../shared/mailbox.js';
import { NO_OWL, type Owl } from '../owl/index.js';
import type { DeskHost } from './desk.js';
import { mainPaneSender, sendIntoPane, type MainPaneSender } from './main-pane.js';

async function letter(text: unknown, sendToMainPane: MainPaneSender): Promise<MailboxReply> {
  const clean = cleanLetter(text);
  if (!clean) return { ok: false, error: 'empty' };
  if (letterLength(clean) > MAX_LETTER) return { ok: false, error: 'long' };
  return sendToMainPane(LETTER_PREFIX + clean);
}

export function postLetter(host: DeskHost, mainPane: string | undefined, text: unknown): Promise<MailboxReply> {
  return letter(text, typed => sendIntoPane(host, mainPane, typed));
}

export function letterPoster(host: DeskHost, owl: Owl, sendToMainPane = mainPaneSender(host, owl)) {
  return (text: unknown): Promise<MailboxReply> => letter(text, owl === NO_OWL ? async () => ({ ok: false, error: 'nomain' }) : sendToMainPane);
}
