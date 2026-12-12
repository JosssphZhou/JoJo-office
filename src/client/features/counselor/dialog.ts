// The counselor's dialog box: a strip along the bottom of the screen, her face on the left and her name
// over her words, which type themselves out (Space or a click shows them whole), with the boss's last line
// over them. Under them, a line for his answer, sent with Enter. While she's thinking, three dots bob where her words go. ✕ or Esc
// closes it (ui/dom.ts's openModal), and the office has the mouse back straight away (input/focus.ts).
import './ui.css';
import { cleanCounselorText, counselorLength, MAX_COUNSELOR_TEXT } from '../../../shared/counselor';
import { tr, trf } from '../../i18n';
import { h, openModal } from '../../ui/dom';

export interface CounselorDialog {
  readonly closed: boolean;
  close(): void;
  /** Her words. When they carry on from what's shown, only the rest is typed out; anything else starts again. */
  say(text: string): void;
  /** What the boss said last, over her words (and her answer to it). */
  asked(text: string): void;
  thinking(on: boolean): void;
  /** Something went wrong (a short word, or '' to clear it). */
  problem(text: string): void;
}

export interface DialogOptions {
  name: string;
  portrait: string;
  /** The boss's own name, in front of his line. */
  me: string;
  /** Sends what he typed; false when it didn't go (and says why with `problem`). */
  send(text: string): Promise<boolean>;
  onClose(): void;
}

/** How long each character takes to appear (ms). */
const TYPE_MS = 38;

export function openCounselorDialog(o: DialogOptions): CounselorDialog {
  const line = h('p.counselor-line', { 'aria-live': 'polite' });
  const dots = h('span.counselor-dots', { 'aria-label': tr('Counselor is thinking') }, h('i'), h('i'), h('i'));
  const words = h('div.counselor-words', {}, line, dots);
  const mine = h('p.counselor-asked');
  const oops = h('span.counselor-problem', { role: 'alert' });
  const input = h('input.counselor-input', { type: 'text', maxlength: String(MAX_COUNSELOR_TEXT * 2), autocomplete: 'off', 'aria-label': trf('Reply to {0}', o.name) });
  const el = h(
    'div.counselor-dialog',
    { role: 'dialog', 'aria-label': o.name },
    h('img.counselor-portrait', { src: o.portrait, alt: '', draggable: 'false' }),
    h('div.counselor-main', {}, h('header', {}, h('h2.counselor-name', {}, o.name), oops), mine, words, h('div.counselor-reply', {}, input, h('kbd.ui-kbd', { 'aria-hidden': 'true' }, 'Enter'))),
  );
  let closed = false;
  let full = '';
  let shown = 0;
  let timer = 0;
  let sending = false;
  const modal = openModal(el, {
    doing: o.name,
    backdropCloses: false,
    onClose() {
      closed = true;
      clearInterval(timer);
      o.onClose();
    },
  });
  modal.backdrop.classList.add('counselor-backdrop');
  dots.hidden = true;
  mine.hidden = true;

  const typing = () => shown < [...full].length;
  const paint = () => (line.textContent = [...full].slice(0, shown).join(''));
  function finish() {
    clearInterval(timer);
    timer = 0;
    shown = [...full].length;
    paint();
  }
  function type() {
    clearInterval(timer);
    timer = window.setInterval(() => {
      shown++;
      paint();
      if (!typing()) finish();
    }, TYPE_MS);
  }

  words.addEventListener('click', () => {
    if (typing()) finish();
    input.focus();
  });
  input.addEventListener('keydown', (e) => {
    // Space shows her words whole while they're typing out, unless you've started writing yours.
    if (e.key === ' ' && typing() && !input.value) {
      e.preventDefault();
      finish();
      return;
    }
    if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    void post();
  });

  async function post() {
    const text = cleanCounselorText(input.value);
    if (sending || !text) return;
    if (counselorLength(text) > MAX_COUNSELOR_TEXT) return dialog.problem(tr('Counselor message too long'));
    sending = true;
    input.disabled = true;
    dialog.problem('');
    try {
      if (await o.send(text)) {
        input.value = '';
        dialog.asked(text);
        dialog.thinking(true);
      }
    } finally {
      sending = false;
      input.disabled = false;
      if (!closed) input.focus();
    }
  }

  const dialog: CounselorDialog = {
    get closed() {
      return closed;
    },
    close: () => modal.close(),
    say(text) {
      if (text === full) return;
      if (!text.startsWith(full)) shown = 0;
      full = text;
      paint();
      if (typing()) type();
    },
    asked(text) {
      mine.hidden = !text;
      mine.replaceChildren(...(o.me ? [h('b', {}, o.me)] : []), text);
    },
    thinking(on) {
      dots.hidden = !on;
      line.hidden = on;
      if (on) finish();
    },
    problem(text) {
      oops.textContent = text;
    },
  };
  // Two frames on, once the office has let go of the mouse for the window.
  requestAnimationFrame(() => requestAnimationFrame(() => !closed && input.focus()));
  return dialog;
}
