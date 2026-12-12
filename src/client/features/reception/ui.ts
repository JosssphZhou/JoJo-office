import { tr } from '../../i18n';
// The guestbook's window: one line to write, and Send. What's written goes up on the board behind the desk
// once the office has it (index.ts sends it; the server cleans and checks it again).
import { MAX_NOTE, cleanNote, noteLength, noteProblem } from '../../../shared/reception';
import { h, openModal, type Modal } from '../../ui/dom';
import { icon } from '../../ui/kit';
import './ui.css';

/** Opens the guestbook. `send` gets the cleaned line when it's one the book takes; the window closes then. */
export function openGuestbook(send: (text: string) => void): Modal {
  const input = h('input.ui-input.guestbook-input', { type: 'text', maxlength: String(MAX_NOTE * 2), placeholder: tr("Write a line"), 'aria-label': tr("Guestbook") }) as HTMLInputElement;
  const count = h('span.guestbook-count');
  const sendBtn = h('button.ui-btn.primary', { type: 'button' }, tr("Sign the guestbook"));
  const paint = () => {
    const n = noteLength(cleanNote(input.value));
    count.textContent = `${n} / ${MAX_NOTE}`;
    count.classList.toggle('over', n > MAX_NOTE);
    sendBtn.toggleAttribute('disabled', noteProblem(cleanNote(input.value)) !== null);
  };
  const el = h(
    'div.ui-window.guestbook',
    { role: 'dialog', 'aria-label': tr("Guestbook") },
    h('header.ui-titlebar', {}, icon('notebook-pen'), h('h2', {}, tr("Guestbook"))),
    h('div.ui-body', {}, input),
    h('footer.ui-footer', {}, count, sendBtn),
  );
  const modal = openModal(el, { doing: tr("✍️ signing the guestbook") });
  const post = () => {
    const text = cleanNote(input.value);
    if (noteProblem(text)) return;
    send(text);
    modal.close();
  };
  input.addEventListener('input', paint);
  input.addEventListener('keydown', (e) => {
    // Enter while an input method is still composing picks the characters, not the line.
    if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) {
      e.preventDefault();
      post();
    }
  });
  sendBtn.addEventListener('click', post);
  paint();
  setTimeout(() => input.focus(), 0);
  return modal;
}
