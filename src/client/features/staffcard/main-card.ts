// The main conversation's card (the owl's, features/owl) in the office's game look: a wooden frame round the
// window, a cream title bar, and its name on a wooden plaque with the owl's crest standing up over the top edge,
// the counselor's talk box's cousin (features/counselor). Only the frame changes: the title bar, the terminal and
// the buttons are the staff card's own (ui.ts), and the window's moving and sizing are every terminal's (live-terminal/frame.ts).
import { h } from '../../ui/dom';
import './main-card.css';

/** The owl's face, drawn on the kit's 24 grid in its stroke, its eyes in the toy yellow (main-card.css). */
const CREST = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M5 9c0-3 3-5 7-5s7 2 7 5v5c0 4-3 6-7 6s-7-2-7-6z"/><circle class="main-card-eye" cx="9" cy="10" r="1.6"/><circle class="main-card-eye" cx="15" cy="10" r="1.6"/><path d="M11 13l1 1.5 1-1.5"/></svg>';

/** The plaque: the crest and the card's title (its `h2`, which the card keeps writing). */
export function mainPlaque(title: HTMLElement): HTMLElement {
  const crest = h('span.main-card-crest');
  crest.innerHTML = CREST;
  return h('div.main-card-plaque', {}, crest, title);
}
