import './frame.css';
import { isPortrait } from '../../player/portrait';
import { dragRect, edgesAt, fitRect, forgetRect, readRect, saveRect, type Edges, type Rect } from './place';

/**
 * The window a pane's terminal is shown in, the same for the owl's card, an employee's and a laptop's (frame.css):
 * the `term-window` on a `term-backdrop`, its `term-box` holding the terminal.
 *
 * Until it is touched it sits at the right of the office, widened to the pane's columns at the terminal's font
 * (`wants`, the terminal's own, view.ts). Its edges and corners resize it and its title bar moves it, and where it
 * was left is remembered for all three (place.ts): from then on it opens there, the font stays as it is however
 * narrow the window gets (`holdsFont`), and the lines that don't fit scroll sideways. A double click on the title
 * bar puts it back. In a portrait window (features/portrait) it fills the window, isn't moved or resized, and where it
 * was left waits for the next landscape one; the terminal in it is narrowed to the columns its text takes, its font
 * growing to fill the window with them (`narrows`, narrow.ts). Call it once the window is on its backdrop, and `dispose` once it has closed.
 */
export function frameWindow(win: HTMLElement, refit: () => void = () => {}) {
  const backdrop = win.parentElement!;
  const header = win.querySelector<HTMLElement>(':scope > header');
  const screen = () => ({ w: window.innerWidth, h: window.innerHeight });
  const box = (): Rect => { const r = win.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
  /** Where it was left (on a smaller screen it is shown fitted to it, and that isn't remembered over it). */
  let placed = readRect();
  let shown: Rect | undefined;
  let dragging = false;
  const show = (r: Rect) => {
    shown = { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) };
    win.classList.add('placed');
    Object.assign(win.style, { left: `${shown.x}px`, top: `${shown.y}px`, width: `${shown.w}px`, height: `${shown.h}px` });
  };
  const unshow = () => {
    shown = undefined;
    win.classList.remove('placed');
    for (const p of ['left', 'top', 'width', 'height']) win.style.removeProperty(p);
  };
  const unplace = () => { placed = undefined; unshow(); };
  const portrait = () => isPortrait(window.innerWidth / window.innerHeight);
  const onScreen = () => { if (portrait()) unshow(); else if (placed) show(fitRect(placed, screen())); };
  onScreen();
  window.addEventListener('resize', onScreen);

  /** A drag of `how` from `e`, painted once a frame and remembered when it is let go. */
  const drag = (e: PointerEvent, el: HTMLElement, how: Edges | 'move') => {
    if (portrait()) return;
    // Keeps the keyboard in the terminal, the title from being selected and the press from reaching what's under it (the backdrop closes the window).
    e.preventDefault();
    e.stopPropagation();
    const start = shown ?? box();
    const from = { x: e.clientX, y: e.clientY };
    let next: Rect | undefined, frame = 0;
    el.setPointerCapture(e.pointerId);
    dragging = true;
    const move = (m: PointerEvent) => {
      // The title bar moves the window only once the pointer has: a click on it stays a click.
      if (!next && how === 'move' && Math.hypot(m.clientX - from.x, m.clientY - from.y) < 4) return;
      if (!next && m.clientX === from.x && m.clientY === from.y) return;
      const first = !next;
      next = dragRect(start, how, m.clientX - from.x, m.clientY - from.y, screen());
      // Lock the font before a painted resize can reach the terminal's ResizeObserver.
      if (first) { placed = next; refit(); }
      frame ||= requestAnimationFrame(() => { frame = 0; if (next) show(next); });
    };
    const end = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('lostpointercapture', end);
      dragging = false;
      if (frame) cancelAnimationFrame(frame);
      if (!next || !win.isConnected) return;
      show(next);
      placed = next;
      saveRect(shown!);
      refit();
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('lostpointercapture', end);
  };

  // The edges and corners are a band either side of the window's frame, found by where the pointer is rather than by
  // elements of their own: the window's rounded corners clip whatever is inside them, and just outside them is the backdrop.
  const edgeName = (how: Edges | undefined) => (how ? `${how.t ? 'n' : how.b ? 's' : ''}${how.l ? 'w' : how.r ? 'e' : ''}` : '');
  backdrop.addEventListener('pointermove', e => { if (!dragging) backdrop.dataset.resize = portrait() ? '' : edgeName(edgesAt(box(), e.clientX, e.clientY)); });
  backdrop.addEventListener('pointerleave', () => { if (!dragging) backdrop.dataset.resize = ''; });
  backdrop.addEventListener('pointerdown', e => {
    const how = e.button === 0 ? edgesAt(box(), e.clientX, e.clientY) : undefined;
    if (how) drag(e, backdrop, how);
  }, true);
  // A press on the band just outside the frame is not a click outside the window.
  backdrop.addEventListener('mousedown', e => { if (edgesAt(box(), e.clientX, e.clientY)) e.stopImmediatePropagation(); }, true);
  if (header) {
    header.addEventListener('pointerdown', e => { if (e.button === 0 && !(e.target as Element).closest('button, a, input')) drag(e, header, 'move'); });
    header.addEventListener('dblclick', e => {
      if (portrait() || (e.target as Element).closest('button, a, input')) return;
      forgetRect();
      unplace();
      refit();
    });
  }
  return {
    wants: (need: number, has: number) => win.style.setProperty('--pane-w', `${Math.ceil(win.offsetWidth + need - has)}px`),
    holdsFont: () => !!placed || portrait(),
    narrows: portrait,
    dispose: () => window.removeEventListener('resize', onScreen),
  };
}
