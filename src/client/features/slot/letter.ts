// The letter paper the letter box (mailbox.ts) opens: one line to the main conversation, typed or dictated (the
// 🎤 and Ctrl+Space of ui/dictate.ts), posted with Enter or the button. The server types it into the main
// conversation's pane after 来自办公室： (shared/mailbox.ts); the page never says which pane. Esc or the ✕
// closes it, and the game takes the mouse straight back (input/focus.ts).
import './letter.css';
import { cleanLetter, letterLength, MAILBOX_PATH, MAX_LETTER, type MailboxReply } from '../../../shared/mailbox';
import { tr, trf } from '../../i18n';
import { dictation } from '../../ui/dictate';
import { h, openModal, toast } from '../../ui/dom';

export interface LetterDeps {
  /** The floor you're on, where the owl comes for the letter. */
  floor(): string;
  /** The letter went in: it sticks out of the slot until the owl takes it. */
  posted(): void;
}

/** What the paper says when a letter didn't go. */
function problem(status: number, reply: MailboxReply): string {
  switch (reply.error) {
    case 'nomain':
      return tr('Can’t find the main conversation, so the letter wasn’t sent');
    case 'empty':
      return tr('Write something first');
    case 'long':
      return trf('That’s too long: at most {0} characters', String(MAX_LETTER));
    case 'failed':
      return tr('The letter didn’t reach the main conversation’s pane');
    default:
      return status === 404 || status === 403 || reply.error === 'refused' ? tr('Letters can’t be posted here') : tr('The letter didn’t go. Try again');
  }
}

export function openLetter(deps: LetterDeps) {
  const area = h('textarea.slot-letter-text', { rows: 4, maxlength: String(MAX_LETTER * 2), placeholder: tr('One line to the main conversation'), 'aria-label': tr('Letter to the main conversation') });
  const count = h('span.slot-letter-count', {});
  const error = h('p.slot-letter-error', { role: 'alert' });
  const send = h('button.slot-letter-send', { type: 'button' }, tr('Post it'));
  const said = dictation({
    insert(text) {
      const { selectionStart: a, selectionEnd: b, value } = area;
      area.value = value.slice(0, a) + text + value.slice(b);
      area.selectionStart = area.selectionEnd = a + text.length;
      paint();
    },
  });
  const paint = () => {
    const n = letterLength(cleanLetter(area.value));
    count.textContent = `${n} / ${MAX_LETTER}`;
    count.classList.toggle('over', n > MAX_LETTER);
    send.disabled = sending || n === 0 || n > MAX_LETTER;
  };
  let sending = false;
  const el = h(
    'div.slot-letter',
    { role: 'dialog', 'aria-label': tr('Letter to the main conversation') },
    h('header', {}, h('h2', {}, tr('A letter to the main conversation'))),
    h('div.slot-letter-paper', {}, area, said.live),
    error,
    h('footer', {}, count, ...(said.button ? [said.button] : []), send),
  );
  const modal = openModal(el, { doing: tr('Writing a letter'), onClose: () => said.drop() });

  async function post() {
    const text = cleanLetter(area.value);
    if (sending || !text || letterLength(text) > MAX_LETTER) return paint();
    sending = true;
    error.textContent = '';
    el.classList.add('sending');
    paint();
    try {
      const res = await fetch(MAILBOX_PATH, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, floor: deps.floor() }) });
      const reply = (await res.json().catch(() => ({}))) as MailboxReply;
      if (res.ok && reply.ok) {
        deps.posted();
        modal.close();
        toast(reply.unconfirmed ? tr('The letter is in, but the main conversation hasn’t picked it up yet') : tr('Posted'));
        return;
      }
      error.textContent = problem(res.status, reply);
    } catch {
      error.textContent = tr('The letter didn’t go. Try again');
    } finally {
      sending = false;
      el.classList.remove('sending');
      paint();
    }
  }

  area.addEventListener('input', paint);
  area.addEventListener('keydown', (e) => {
    if (said.key(e)) return;
    // Enter posts; not while an input method is still putting the characters together.
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
      e.preventDefault();
      void post();
    }
  });
  send.addEventListener('click', () => void post());
  paint();
  // After the key that opened it has been typed somewhere: E pressed at the box must not start the letter with an e.
  requestAnimationFrame(() => requestAnimationFrame(() => area.focus()));
}
