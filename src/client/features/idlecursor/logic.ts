/**
 * In fullscreen the mouse pointer over the scene goes once it has rested a moment, and comes back as soon
 * as it moves or a window opens. Out of fullscreen it's always there.
 */

/** How long the pointer rests before it goes, in ms. */
export const IDLE_MS = 2000;

/** What the idle pointer asks of the page (see installIdleCursor). */
export interface IdleCursorEnv {
  /** Whether the office fills the screen (see fullscreenNow). */
  fullscreen(): boolean;
  /** Whether something you point at with the mouse is open: a window, the emote wheel, the ping wheel. */
  busy(): boolean;
  /** Hides the pointer over the scene, or shows it again. */
  hide(hidden: boolean): void;
}

export class IdleCursor {
  private hidden = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly env: IdleCursorEnv) {}

  /** The mouse moved or a button went down: the pointer shows, and goes again once it rests. */
  moved() {
    this.set(false);
    this.rearm();
  }

  /** Fullscreen came or went, or a window opened or closed: back out of fullscreen or into a window, the pointer shows. */
  changed() {
    if (!this.env.fullscreen() || this.env.busy()) this.set(false);
    this.rearm();
  }

  private rearm() {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (!this.env.fullscreen()) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      if (this.env.fullscreen() && !this.env.busy()) this.set(true);
    }, IDLE_MS);
  }

  private set(hidden: boolean) {
    if (hidden === this.hidden) return;
    this.hidden = hidden;
    this.env.hide(hidden);
  }
}

/** The attribute the Mac client puts on <html> while its window is fullscreen (see desktop/fullscreen.mjs). */
export const DESKTOP_FULLSCREEN_ATTR = 'data-desktop-fullscreen';
/** The event it sends when that changes. */
export const DESKTOP_FULLSCREEN_EVENT = 'desktop-fullscreen';

/**
 * Whether the office fills the screen: the page asked for it (document.fullscreenElement), the browser's own
 * fullscreen, or the Mac client's, which the page isn't told of but by its attribute. A client older than
 * that attribute is fullscreen when the page is exactly the size of the screen.
 */
export function fullscreenNow(doc: Pick<Document, 'fullscreenElement' | 'documentElement'>, win: Pick<Window, 'matchMedia' | 'innerWidth' | 'innerHeight' | 'screen'>): boolean {
  if (doc.fullscreenElement || doc.documentElement.hasAttribute(DESKTOP_FULLSCREEN_ATTR)) return true;
  if (win.matchMedia('(display-mode: fullscreen)').matches) return true;
  return win.innerWidth === win.screen.width && win.innerHeight === win.screen.height;
}
