import { visiting } from '../../shared/visitor';
import { tr } from '../../i18n';
/**
 * The boss's computer, played in front of you: if the browser build of Balatro has been made on this Mac
 * (scripts/balatro-web/), a window opens over the office with the game in a frame, and the keys and the mouse go
 * straight to it. The game's files are served by the office to this machine only (server/bossoffice/web.ts). The
 * window is nearly the whole office window, and the game page fits the game into the frame whole, at 16:9 with
 * black round it (scripts/balatro-web/fit.js).
 *
 * Closing the window (✕, Esc, ⌘Esc, or anything else that closes the office's windows) only hides it: the game page
 * stays, asleep, with no frames and no sound (scripts/balatro-web/keep.js), and J brings back the same screen of the
 * same run. Only Quit, the window's or the game's own, takes the page down, which frees the memory it takes (about
 * 1 GB); the run is kept in the browser's IndexedDB, so the next J, or a reload of the office, can carry it on from
 * the title screen.
 *
 * The page lives in a layer of its own over the office, not in the window openModal makes: openModal takes its
 * window out of the page when it closes, and a frame taken out of the page is gone. openModal gets a stand-in, for
 * the dimmed office, Esc, and the status line, and the layer shows and hides with it.
 *
 * Esc also closes the window while the same-origin game frame has focus.
 */
import { BALATRO_WEB } from '../../../shared/bossoffice';
import type { Ctx } from '../../core/context';
import { h, openModal, type Modal } from '../../ui/dom';
import './ui.css';

/** How often the page asks whether the browser build is there, while nobody's using it. */
const ASK_MS = 60_000;

/** What keep.js gives the office on the game's page. */
interface GamePage extends Window {
  officeSleep?(): void;
  officeWake?(): void;
  officeSave?(done: () => void): void;
  /** Set by the office: the game's own Quit ended it. */
  officeQuit?: () => void;
}

/** How long Quit waits for the run to be written to IndexedDB before it takes the page down anyway. */
const SAVE_WAIT_MS = 3000;

export interface BalatroWeb {
  /** Whether the browser build has been made here, as far as the last ask knows. */
  ready(): boolean;
  /** Opens the window with the game in it, if the build is there: the game left hidden last time, or a new one. */
  open(): void;
}

export function createBalatroWeb(ctx: Ctx): BalatroWeb {
  if (visiting()) return { ready: () => false, open() {} };
  let ready = false;
  let modal: Modal | undefined;
  /** The game, from the first J until Quit: its layer over the office and its frame. */
  let game: { layer: HTMLElement; frame: HTMLIFrameElement } | undefined;

  async function ask() {
    if (!document.hidden) {
      try {
        const res = await fetch(BALATRO_WEB.status, { cache: 'no-store' });
        ready = res.ok && !!((await res.json()) as { ready?: boolean }).ready;
      } catch {
        ready = false;
      }
    }
    setTimeout(ask, ASK_MS);
  }
  void ask();

  const page = (frame: HTMLIFrameElement) => frame.contentWindow as GamePage | null;

  function start() {
    const frame = h('iframe.balatro-frame', {
      title: tr("Balatro"),
      allow: 'autoplay; fullscreen; gamepad',
      src: BALATRO_WEB.prefix,
    }) as HTMLIFrameElement;
    // Nothing but the game, Quit and the ✕ (the empty heading pushes the buttons right).
    const quitButton = h('button.btn.balatro-quit', { type: 'button', onclick: () => void quit() }, tr("Quit"));
    const close = h('button.btn.close', { type: 'button', 'aria-label': tr("Close"), title: tr("Close (Esc)"), onclick: () => modal?.close() }, '✕');
    const win = h('div.modal.balatro-window', { role: 'dialog', 'aria-label': tr("🃏 Balatro (web version)") }, h('header', {}, h('h2', {}), quitButton, close), frame);
    const layer = h('div.balatro-layer', {}, win);
    document.body.append(layer);
    // Let the game have the keyboard once it has loaded.
    frame.addEventListener('load', () => {
      const win = page(frame);
      if (!win || game?.frame !== frame) return;
      // Events in an iframe do not bubble to the office's modal handler.
      win.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopImmediatePropagation();
        // Let the normal modal and player handlers track Esc until keyup,
        // so mouse-look is not re-captured while the browser is still releasing it.
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
      }, true);
      // The game's own Quit, on its title screen, does what the window's Quit does.
      win.officeQuit = () => void (game?.frame === frame && quit());
      // Closed again while it loaded: it sleeps until the next J.
      if (modal) win.focus();
      else win.officeSleep?.();
    });
    return { layer, frame };
  }

  function open() {
    if (modal || !ready) return;
    document.exitPointerLock?.();
    game ??= start();
    const { layer, frame } = game;
    layer.classList.add('shown');
    modal = openModal(h('div.balatro-stand-in'), { doing: tr("🃏 Playing Balatro"), backdropCloses: false, closeButton: false, onClose: hide });
    page(frame)?.officeWake?.();
    page(frame)?.focus();
  }

  /** The window closed, however it closed: the game stays, hidden and asleep. */
  function hide() {
    modal = undefined;
    if (!game) return;
    const { layer, frame } = game;
    layer.classList.remove('shown');
    page(frame)?.officeSleep?.();
    // A hidden frame mustn't keep the keyboard: the office's keys are the office's again.
    frame.blur();
    window.focus();
  }

  /** Quit: the window closes and the page goes, once the run is safe in IndexedDB. */
  async function quit() {
    const gone = game;
    if (!gone) return;
    modal?.close();
    game = undefined;
    await new Promise<void>((done) => {
      setTimeout(done, SAVE_WAIT_MS);
      const win = page(gone.frame);
      if (win?.officeSave) win.officeSave(done);
      else done();
    });
    gone.frame.setAttribute('src', 'about:blank');
    gone.layer.remove();
  }

  // While the window is open, no key reaches the office.
  ctx.keys.add('guard', () => !!modal);
  return { ready: () => ready, open };
}
