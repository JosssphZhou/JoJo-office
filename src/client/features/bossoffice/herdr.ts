import { tr } from '../../i18n';
/**
 * The boss's whole herdr on the boss's computer: E at the monitor opens it in a window over the office,
 * the boss's own herdr client as Ghostty draws it (features/live-terminal), with every key going to it, Esc and
 * herdr's prefix key included. Only ⌘Esc and the ✕ close the window.
 *
 * Closing only hides it, the way Balatro's window is hidden (web.ts): the terminal stays in a layer of its own
 * over the office, the server is told to stop sending its screen (live.visible false), and the herdr client on
 * the server keeps running. E again shows the same terminal and has the server send the whole screen.
 *
 * It is there only where the server has it on (`AGENT_OFFICE_BOSS_HERDR=1`, features.bossHerdr) and lets this
 * page use it: the boss signed in, or the office's own page on this Mac (GET /boss/herdr/status). Never in the
 * visitor office.
 */
import { BOSS_HERDR, BOSS_HERDR_STATUS } from '../../../shared/protocol/boss-herdr';
import type { Ctx } from '../../core/context';
import { features } from '../../core/features';
import { visiting } from '../../shared/visitor';
import { store } from '../../state';
import { h, openModal, toast, type Modal } from '../../ui/dom';
import type { LiveView, LiveViewOptions } from '../live-terminal/view';
import { closeHint } from '../live-terminal/hint';
import './herdr.css';

/** What mounts a live terminal (features/live-terminal's `mount`, which routes the server's frames to it). */
export type MountTerminal = (parent: HTMLElement, id: string, opts: LiveViewOptions) => Promise<LiveView | undefined>;

export interface BossHerdr {
  /** Whether this page may open the boss's herdr, as far as the last ask knows. */
  allowed(): boolean;
  /** Opens the window: the terminal left hidden last time, or a new one. */
  open(): void;
}

/** The office left showing round the window (herdr.css's padding on .boss-herdr-layer), and the ledge under it, in CSS pixels. */
const WINDOW_MARGIN = 20;
const WINDOW_LEDGE = 4;

export function createBossHerdr(ctx: Ctx, mount: MountTerminal): BossHerdr {
  let allowed = false;
  let modal: Modal | undefined;
  /** The terminal, from the first E until the floor changes: its layer over the office, and the view once mounted. */
  let shown: { layer: HTMLElement; view?: LiveView } | undefined;

  async function ask() {
    if (!features.bossHerdr || visiting()) return void (allowed = false);
    try {
      const res = await fetch(BOSS_HERDR_STATUS, { cache: 'no-store' });
      allowed = res.ok && ((await res.json()) as { ok?: boolean }).ok === true;
    } catch {
      allowed = false;
    }
  }
  void ask();
  // Signed in or out, or the office restarted: ask again.
  ctx.messages.on('welcome', () => void ask());

  function start() {
    const status = h('span.live-status', { role: 'status' });
    const body = h('div.boss-herdr-body');
    const close = h('button.btn.close', { type: 'button', 'aria-label': tr("Close"), title: tr("Close (⌘Esc)"), onclick: () => modal?.close() }, '✕');
    const header = h('header', {}, h('h2', {}, 'herdr', h('small', {}, tr("Boss's computer"))), status, closeHint(), close);
    const win = h('div.modal.boss-herdr-window', { role: 'dialog', 'aria-label': 'herdr' }, header, body);
    const layer = h('div.boss-herdr-layer', {}, win);
    // A click on the dimmed office round the window closes it, as a click outside a card or an employee's terminal does.
    layer.addEventListener('mousedown', (e) => { if (e.target === layer) modal?.close(); });
    document.body.append(layer);
    const term: { layer: HTMLElement; view?: LiveView } = { layer };
    // The pane is the boss's own size, in a window over the office with a margin of it showing round the edge
    // (herdr.css); its font is as big as fits there (live-terminal/fit.ts), below a card's 12 if it must: 48 rows
    // at 12 are about 750 pixels, taller than a laptop's browser.
    const frame = () => win.offsetWidth - win.clientWidth;
    const room = () => ({
      width: window.innerWidth - 2 * WINDOW_MARGIN - frame() - 6,
      height: window.innerHeight - 2 * WINDOW_MARGIN - WINDOW_LEDGE - header.offsetHeight - frame() - 6,
    });
    void mount(body, BOSS_HERDR, {
      typing: true, room, noKeys: true, minFontSize: 8,
      status: (text, failed) => { status.textContent = text; status.classList.toggle('failed', failed); },
      leave: () => modal?.close(),
      alive: () => shown === term,
    }).then((view) => {
      if (shown !== term) return view?.dispose();
      term.view = view;
      // Closed again while it loaded: hidden until the next E.
      if (!modal) view?.shown(false);
    }).catch(() => {
      if (shown !== term) return;
      modal?.close();
      drop();
      toast(tr('The terminal could not load. Please try again.'), 'warn');
    });
    return term;
  }

  function open() {
    if (modal || !allowed) return;
    document.exitPointerLock?.();
    const again = !!shown;
    shown ??= start();
    shown.layer.classList.add('shown');
    // Esc is herdr's: the window has no Esc of its own. ⌘Esc, the ✕ and a click outside it close it.
    modal = openModal(h('div.boss-herdr-stand-in'), { doing: tr("💻 Using herdr"), escCloses: false, backdropCloses: false, closeButton: false, onClose: hide });
    if (again) shown.view?.shown(true);
  }

  /** The window closed, however it closed: the terminal stays, hidden, and the server stops sending its screen. */
  function hide() {
    modal = undefined;
    if (!shown) return;
    shown.layer.classList.remove('shown');
    shown.view?.shown(false);
    // A hidden terminal mustn't keep the keyboard: the office's keys are the office's again.
    window.focus();
  }

  /** Another floor: features/live-terminal has taken the terminal out; the next E makes a new one. */
  function drop() {
    shown?.layer.remove();
    shown = undefined;
  }
  store.on('floor', () => { modal?.close(); drop(); });

  // While the window is open, no key reaches the office.
  ctx.keys.add('guard', () => !!modal);
  return { allowed: () => allowed, open };
}
