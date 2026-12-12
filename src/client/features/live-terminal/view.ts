import { Terminal } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';
import type { LiveFrame } from '../../../shared/protocol/live-terminal';
import { BOSS_HERDR } from '../../../shared/protocol/boss-herdr';
import type { Net } from '../../net';
import { tr } from '../../i18n';
import { IMAGE_CHUNK, IMAGE_TYPES, MAX_IMAGE } from '../../../shared/live-image';
import { h, toast } from '../../ui/dom';
import { visiting } from '../../shared/visitor';
import { stripMouse } from './replay';
import type { TerminalFind } from '../../ui/terminal';
import { highlight, scrollPlan } from './find';
import { keyAction } from './keys';
import { columnsAt, fitColumns, fitFont, paneWidth, zoomed } from './fit';
import { NARROW, Settle, narrowFont, usedColumns } from './narrow';
import { FONT_SIZE, GHOSTTY_LOOK } from './theme';
import { fontsReady } from './font';
import './view.css';

export interface LiveViewOptions {
  /** Keys go to the pane from the start (a laptop's, the boss's herdr), or only after a click on the screen (a card). */
  typing: boolean;
  status(text: string, failed: boolean): void;
  /** ⌘Esc was pressed. */
  leave?(): void;
  /** Asked once the module is in: false when the owner has gone by then, and nothing is mounted. */
  alive?(): boolean;
  /**
   * The most room the pane may take (the boss's herdr, whose window then wraps around it, its font the
   * largest that fits). Without it the terminal fills the box it was put in (frame.ts), at `fontSize`.
   */
  room?(): { width: number; height: number };
  /** A line a search found, to scroll to and light up once the terminal has its first screen. */
  find?: TerminalFind;
  /** No buttons for the keys a keyboard can't send (a window with the whole keyboard, the boss's herdr). */
  noKeys?: boolean;
  /** The font's starting point for fitting the pane (FONT_SIZE when not given); in a box, its size, and its rows scroll. */
  fontSize?: number;
  /** The smallest the font shrinks to so the whole pane fits (12 when not given). */
  minFontSize?: number;
  /** In a box: how wide the box must be (`need`, as `has` is now) for the pane's columns at `fontSize`, so its window can widen to it (frame.ts). */
  wants?(need: number, has: number): void;
  /** In a box: its window was sized by hand (frame.ts), so the font stays at `fontSize` however narrow it is, and the lines that don't fit scroll sideways. */
  holdsFont?(): boolean;
  /** In a box: its window is portrait (frame.ts), so the pane is narrowed to the columns its text takes and the font follows them (narrow.ts). */
  narrows?(): boolean;
}

export interface LiveView {
  readonly id: string;
  /** What holds the screen, and the buttons for the keys a keyboard can't send (the owner puts them where it likes). */
  readonly el: HTMLElement;
  readonly keys: HTMLElement;
  frame(f: LiveFrame): void;
  /** Scrolls the pane to a line a search found and lights it up, or says it has scrolled out (once the terminal is ready). */
  find(f: TerminalFind): void;
  /** How far up the pane is scrolled (herdr's own scroll, shared with Ghostty). */
  scrolled(away: number): void;
  /** Its window changed sizing mode, even if its measured dimensions did not change. */
  fit(): void;
  disconnected(reason: 'unavailable' | 'input' | 'slow'): void;
  /** The server's answer to an image that was pasted or dropped. */
  imaged(msg: { ok: boolean; reason?: 'type' | 'size' | 'failed' }): void;
  reconnect(): void;
  typing(on: boolean): void;
  /**
   * The boss's herdr only: its window was hidden (false) or shown again (true). Hidden, the server stops
   * sending its screen and takes no keys; shown, it is opened again and sends the whole screen.
   */
  shown(on: boolean): void;
  /** Takes the terminal out and closes the pane's stream. */
  dispose(): void;
}

/** Only one pane's stream is open per connection, so only one view is: the last one mounted. */
let current: LiveView | undefined;
/** The boss's whole herdr (BOSS_HERDR), a stream of its own beside the pane's, kept while its window is hidden. */
let kept: LiveView | undefined;
const viewOf = (id: string) => (id === BOSS_HERDR ? kept : current?.id === id ? current : undefined);
/** The server's messages, to whichever view is open. */
export const liveViews = {
  frame(msg: LiveFrame & { workerId: string }) { viewOf(msg.workerId)?.frame(msg); },
  scrolled(msg: { workerId: string; away: number }) { viewOf(msg.workerId)?.scrolled(msg.away); },
  closed(msg: { workerId: string; reason: 'unavailable' | 'input' | 'slow' }) { viewOf(msg.workerId)?.disconnected(msg.reason); },
  imaged(msg: { workerId: string; ok: boolean; reason?: 'type' | 'size' | 'failed' }) { viewOf(msg.workerId)?.imaged(msg); },
  reconnect() { current?.reconnect(); kept?.reconnect(); },
  offline() { current?.disconnected('unavailable'); kept?.disconnected('unavailable'); },
  dispose(keep?: string) { if (current?.id !== keep) current?.dispose(); kept?.dispose(); },
};

/** What xterm reports without being typed on: the mouse and the window's focus. The pane's keys are keys only. */
const REPORTS = /^\x1b\[(?:<|M|I$|O$)/;
/** A mouse report in SGR encoding (DECSET 1006): the button with its modifier and motion bits, then where. */
const SGR_MOUSE = /^\x1b\[<(\d+);\d+;\d+[Mm]$/;
/**
 * The mouse reports the boss's herdr takes, as it takes them from Ghostty: a button going down or up, or
 * moving with a button held (a drag). herdr asked for the mouse to pick a workspace, a tab or a pane with it.
 * A move with no button held (32 + 3) only hovers, and the wheel (64 up) keeps going by live.scroll.
 */
const herdrClick = (data: string) => {
  const m = SGR_MOUSE.exec(data);
  if (!m) return false;
  const b = Number(m[1]);
  return !(b & 64) && !(b & 32 && (b & 3) === 3);
};
/** The most lines one wheel message moves (the server takes up to 200). */
const WHEEL_MAX = 120;
/** After the pane is scrolled to a line a search found, when the screen is looked at for it: herdr's frame follows the scroll within a moment. */
const FIND_LOOKS_MS = [350, 700, 1200, 2000];
/**
 * herdr sends a frame for every state the pane passes through, about 60 a second, where Ghostty showing
 * herdr only paints what is there at its next frame. Claude Code redrawing its status line passes through
 * a screen without it (the conversation two rows lower) for a moment, so a frame of that screen is followed
 * a tick later by the right one, and painted on its own it shows as the screen jumping. So the screen is
 * painted once the frames have stopped coming for HOLD_QUIET_MS (two of herdr's ticks), and at least every
 * HOLD_MAX_MS while they keep coming: the frames go into the terminal as they arrive, inside synchronized
 * output (DECSET 2026), and the hold is let go then.
 */
const HOLD_QUIET_MS = 34;
const HOLD_MAX_MS = 100;
/** herdr's own synchronized output marks, one pair per frame; the frames are held together instead. */
const SYNC_MARKS = /\x1b\[\?2026[hl]/g;

/**
 * One pane's live terminal inside `parent`, drawn and typed into the way Ghostty shows the pane in
 * herdr: a screen repainted by herdr's frames at the pane's own size, every key sent to the pane, the
 * wheel going to herdr (which scrolls the pane's history, or hands it to the program that asked for the
 * mouse). The owner decides where it sits and what closes it. Mounting opens the pane's stream on the
 * server, and `dispose` closes it.
 */
export function mountLiveTerminal(parent: HTMLElement, net: Net, id: string, opts: LiveViewOptions): LiveView {
  const boss = id === BOSS_HERDR;
  if (boss) kept?.dispose(); else current?.dispose();
  const host = h('div.live-host');
  const latest = h('button.btn.live-latest.hidden', { type: 'button' }, tr('Back to latest'));
  const keys = h('div.live-keys', { role: 'group', 'aria-label': tr('Keys') });
  const el = h('div.live-view', { 'data-ready': 'false', 'data-typing': String(opts.typing), 'data-away': '0' }, host, latest);
  parent.append(el);
  // herdr owns the scrollback (the wheel scrolls it there), so xterm keeps none of its own.
  // Where herdr has the mouse (the boss's herdr), ⌥ and a drag selects text instead, the way Ghostty's ⇧ does.
  const term = new Terminal({ ...GHOSTTY_LOOK, scrollback: 0, allowProposedApi: true, macOptionIsMeta: true, macOptionClickForcesSelection: boss, disableStdin: true });
  // A visitor's terminal is a screen to read: it takes no keys, no pasted text or image, and has no key buttons.
  // The wheel still scrolls it: the visitor office keeps each demo screen's history (server/visitor/handlers.ts).
  const demo = visiting();
  const base = opts.fontSize ?? FONT_SIZE;
  // The size ⌘= ⌘- zoomed to; undefined while the font fits the pane to its box (fit.ts), as it opens and after ⌘0.
  let size: number | undefined, drawnSize = base, drawnFamily = term.options.fontFamily;
  let alive = true, ready = false, typing = opts.typing && !demo, swallow = false, hidden = false;
  let pendingFind = opts.find, looks: ReturnType<typeof setTimeout>[] = [], unlight: (() => void) | undefined;
  const refresh = () => {
    el.dataset.ready = String(ready); el.dataset.typing = String(typing);
    // A terminal being typed into keeps Esc for the pane (ui/dom.ts): only ⌘Esc closes its window.
    el.toggleAttribute('data-keeps-esc', ready && typing);
    term.options.disableStdin = !(ready && typing);
    for (const b of keys.querySelectorAll('button')) b.disabled = !(ready && typing);
    // A live terminal says nothing while it works: only a demo says so, and a broken one says what broke.
    if (ready) opts.status(demo ? tr('Demo screen') : '', false);
  };
  let hold: ReturnType<typeof setTimeout> | undefined, holdSince = 0;
  const letGo = () => { hold = undefined; holdSince = 0; if (alive) term.write('\x1b[?2026l', () => follow()); };
  const stopFind = () => { looks.forEach(clearTimeout); looks = []; unlight?.(); unlight = undefined; };
  /**
   * Brings the line a search found into view and lights it up. Beside the pane's own history it
   * scrolls herdr's pane (the same scroll Ghostty shows) up to the line; a line that is already on
   * the screen needs none. The screen is looked at once herdr's frame has followed.
   */
  const startFind = (f: TerminalFind) => {
    stopFind();
    const up = scrollPlan(f, term.rows);
    const gone = () => toast(tr('That line has scrolled out of the terminal since'), 'warn');
    if (up === undefined || !net.up) return gone();
    if (up > 0) {
      net.send({ t: 'live.scroll', workerId: id, bottom: true });
      for (let left = up; left > 0; left -= WHEEL_MAX) net.send({ t: 'live.scroll', workerId: id, lines: -Math.min(left, WHEEL_MAX) });
    }
    const delays = up > 0 ? FIND_LOOKS_MS : [0, ...FIND_LOOKS_MS.slice(0, 2)];
    delays.forEach((ms, i) => looks.push(setTimeout(() => {
      if (!alive) return;
      unlight = highlight(term, f, up);
      if (unlight) return void looks.forEach(clearTimeout);
      if (i === delays.length - 1) gone();
    }, ms)));
  };
  const can = () => ready && typing && net.up;
  const send = (data: string) => { if (can()) net.send({ t: 'live.input', workerId: id, data }); };
  const press = (...names: string[]) => { if (can()) net.send({ t: 'live.input', workerId: id, keys: names }); };
  // The GPU renderer draws on a canvas, so the browser checks (tests/browser) read the screen's text here.
  Object.defineProperty(el, 'screenText', { value: () => Array.from({ length: term.rows }, (_, y) => term.buffer.active.getLine(term.buffer.active.viewportY + y)?.translateToString(true) ?? '').join('\n') });
  // Frames that come before the font is in wait in the terminal's buffer, and are drawn once it opens.
  const opened = fontsReady().then(() => {
    if (!alive) return false;
    term.open(host);
    if (typing) term.focus();
    fit();
    return true;
  });
  // The GPU renderer draws box, block and shade characters edge to edge from xterm's own shapes, as Ghostty draws them; the page's own renderer is the fallback.
  // A demo screen is plain lines of text, read on whatever a visitor has (a phone, mostly): it keeps the page's own renderer, and asks for no second GPU context.
  if (demo) el.dataset.renderer = 'dom';
  else void opened.then(open => (open ? import('@xterm/addon-webgl') : undefined)).then((addon) => {
    if (!addon) return;
    const { WebglAddon } = addon;
    if (!alive) return;
    try {
      const gl = new WebglAddon();
      gl.onContextLoss(() => { gl.dispose(); el.dataset.renderer = 'dom'; fit(); });
      term.loadAddon(gl);
      el.dataset.renderer = 'webgl';
      fit();
    } catch { el.dataset.renderer = 'dom'; }
  }).catch(() => { el.dataset.renderer = 'dom'; });
  term.onData(data => { if (!REPORTS.test(data) || (boss && herdrClick(data))) send(data); });
  latest.addEventListener('click', () => { if (ready) net.send({ t: 'live.scroll', workerId: id, bottom: true }); if (typing) term.focus(); });

  // The wheel goes to herdr in whole lines; sideways it scrolls the box when the pane is wider than it.
  // A box shorter than the pane (every pane's terminal, frame.ts) shows the rest of the screen first: going up it scrolls to its
  // top before reaching into the history, and coming down it leaves the history before scrolling itself.
  let wheel = 0, wheelFrame = 0, away = 0, boxScrolls = !opts.room;
  host.addEventListener('wheel', e => {
    e.stopPropagation();
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    const boxCan = boxScrolls && (e.deltaY < 0 ? host.scrollTop > 1 : !away && host.scrollTop + host.clientHeight < host.scrollHeight - 2);
    if (boxCan) return;
    e.preventDefault();
    if (!ready || !net.up) return;
    const cell = (host.querySelector<HTMLElement>('.xterm-screen')?.offsetHeight ?? 0) / Math.max(1, term.rows) || 18;
    wheel += e.deltaMode === 1 ? e.deltaY : e.deltaMode === 2 ? e.deltaY * term.rows : e.deltaY / cell;
    wheelFrame ||= requestAnimationFrame(() => {
      wheelFrame = 0;
      const lines = Math.max(-WHEEL_MAX, Math.min(WHEEL_MAX, Math.trunc(wheel)));
      wheel -= lines;
      if (lines) { stopFind(); net.send({ t: 'live.scroll', workerId: id, lines }); }
    });
  }, { passive: false, capture: true });

  // An image pasted (Cmd+V of a screenshot) or dropped goes to the pane as a file, the way herdr would paste it for you.
  const imageIn = (files: FileList | null | undefined) => [...files ?? []].find(f => f.type.startsWith('image/'));
  const upload = async (file: File) => {
    if (!ready || !net.up || demo) return;
    if (!(IMAGE_TYPES as readonly string[]).includes(file.type)) return toast(tr('Only PNG, JPEG, GIF and WebP images can be pasted.'), 'warn');
    if (file.size > MAX_IMAGE) return toast(tr('The image is larger than 8 MB.'), 'warn');
    const bytes = new Uint8Array(await file.arrayBuffer());
    for (let at = 0, seq = 0; at < bytes.length; at += IMAGE_CHUNK, seq++) {
      let binary = '';
      for (let i = at; i < Math.min(bytes.length, at + IMAGE_CHUNK); i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + 0x8000, at + IMAGE_CHUNK, bytes.length)));
      net.send({ t: 'live.image', workerId: id, seq, last: at + IMAGE_CHUNK >= bytes.length, mime: file.type, data: btoa(binary) });
    }
    term.focus();
  };
  // Text is pasted as Ghostty pastes it into herdr: inside bracketed-paste marks, so the pane takes it as one paste.
  host.addEventListener('paste', e => {
    const file = imageIn(e.clipboardData?.files);
    e.preventDefault(); e.stopPropagation();
    if (file) return void upload(file);
    const text = e.clipboardData?.getData('text/plain');
    if (text) send(`\x1b[200~${text.replace(/\r?\n/g, '\r')}\x1b[201~`);
  }, true);
  host.addEventListener('dragover', e => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); el.classList.add('dropping'); } });
  host.addEventListener('dragleave', () => el.classList.remove('dropping'));
  host.addEventListener('drop', e => {
    e.preventDefault(); el.classList.remove('dropping');
    const file = imageIn(e.dataTransfer?.files);
    if (file) void upload(file);
  });
  host.addEventListener('pointerdown', () => { if (!typing && !demo) { typing = true; refresh(); } term.focus(); }, true);

  // Every key goes to the pane (keys.ts); xterm only types text. xterm's own replies to the terminal never go out.
  term.attachCustomKeyEventHandler(e => {
    // Nothing is typed into a demo screen: the key is left alone, so Esc reaches the window and closes it.
    if (demo) return false;
    if (e.type !== 'keydown') return !swallow;
    const action = keyAction(e);
    swallow = !!action;
    if (!action) return true;
    if ('send' in action) { e.preventDefault(); press(action.send); return false; }
    switch (action.do) {
      case 'close': e.preventDefault(); opts.leave?.(); break;
      case 'copy': if (term.hasSelection()) { e.preventDefault(); void navigator.clipboard?.writeText(term.getSelection()).catch(() => {}); } break;
      case 'all': e.preventDefault(); term.selectAll(); break;
      case 'bigger': case 'smaller': e.preventDefault(); size = zoomed(drawnSize, action.do); fit(); break;
      case 'reset': e.preventDefault(); size = undefined; fit(); break;
      // ⌘V: the browser's paste event follows (above). Any other ⌘ key is the browser's.
    }
    return false;
  });
  for (const [label, key] of demo || opts.noKeys ? [] : ([['Esc', 'esc'], ['Ctrl+C', 'ctrl+c'], ['↑', 'up'], ['↓', 'down'], ['←', 'left'], ['→', 'right'], ['Enter', 'enter']] as const)) {
    keys.append(h('button.btn', { type: 'button', 'data-key': key, onclick: () => { press(key); term.focus(); } }, label));
  }

  // A portrait window's terminal: the font its text's columns settle on (narrow.ts), looked at again each time the screen
  // is painted, and a fade over its right edge (view.css) while a row runs on past what shows.
  const settle = new Settle();
  let growing = 0, narrowWidth = 0, cut: HTMLElement | undefined;
  const narrowed = (width: number): number | undefined => {
    const narrow = !opts.room && size === undefined && !!opts.narrows?.(), family = narrowFont(narrow);
    // xterm measures its cells afresh on a new font (fit.ts measures on the one it has).
    if (term.options.fontFamily !== family) term.options.fontFamily = family;
    if (!narrow) { settle.reset(); delete el.dataset.fit; delete el.dataset.cut; delete el.dataset.used; delete el.dataset.cols; return undefined; }
    // A window of a new width is fitted afresh (a scrollbar coming and going is not one).
    if (Math.abs(width - narrowWidth) > 24) { settle.reset(); narrowWidth = width; }
    const { used, widest } = usedColumns(term, typing);
    const font = settle.want(fitColumns(term, width, used, NARROW.min, base), performance.now());
    cut ??= el.appendChild(h('div.live-cut'));
    Object.assign(el.dataset, { fit: 'narrow', used: String(used), cols: String(term.cols), cut: String(widest > columnsAt(term, width, font)) });
    return font;
  };
  /** The font follows the text; a bigger one it is waiting to settle on is looked at again every frame until it has. */
  const follow = () => {
    if (growing) { cancelAnimationFrame(growing); growing = 0; }
    if (!alive || !ready || !opts.narrows?.()) return;
    if (narrowed(host.clientWidth - 8) !== drawnSize || term.options.fontFamily !== drawnFamily) fit();
    if (settle.waiting) growing = requestAnimationFrame(follow);
  };

  const fit = () => {
    if (!alive || !host.isConnected) return;
    const pad = 8;
    const room = opts.room?.() ?? { width: host.clientWidth, height: host.clientHeight };
    if (!room.width || !room.height) return;
    // In a box the pane is drawn at its font and its rows scroll, opening on the bottom; the boss's herdr fills its room as big as it fits.
    const gpu = el.dataset.renderer === 'webgl';
    const narrow = narrowed(room.width - pad);
    const drawn = fitFont(term, { width: room.width - pad, height: room.height - pad }, size ?? narrow, gpu, base, opts.holdsFont?.() ? base : opts.minFontSize, !opts.room);
    if (!opts.room) opts.wants?.(paneWidth(term, base, gpu) + pad, host.clientWidth);
    drawnSize = drawn.size; drawnFamily = term.options.fontFamily;
    // The size it landed on, for the browser checks (tests/browser).
    el.dataset.font = String(drawn.size);
    if (opts.room) {
      const fits = drawn.width + pad <= room.width && drawn.height + pad <= room.height;
      host.style.width = `${Math.min(room.width, drawn.width + pad)}px`;
      host.style.height = `${Math.min(room.height, drawn.height + pad)}px`;
      // A pane that fits leaves nothing to scroll, so a pixel of rounding can't take the wheel from herdr.
      host.style.overflow = fits ? 'hidden' : '';
      boxScrolls = !fits;
    }
    requestAnimationFrame(() => { host.scrollLeft = 0; host.scrollTop = boxScrolls ? host.scrollHeight : 0; });
  };
  const resize = new ResizeObserver(() => { if (!opts.room) fit(); });
  resize.observe(host);
  // The boss's herdr keeps the size of the boss's own terminal: a new window size only asks the server for it again.
  let sizing: ReturnType<typeof setTimeout> | undefined;
  const askSize = () => {
    clearTimeout(sizing);
    sizing = setTimeout(() => { if (alive && ready && !hidden && net.up) net.send({ t: 'live.resize', workerId: BOSS_HERDR, cols: term.cols, rows: term.rows }); }, 200);
  };
  const onWindow = () => { fit(); if (boss) askSize(); };
  if (opts.room) window.addEventListener('resize', onWindow);
  refresh(); opts.status('', false);
  net.send({ t: 'live.open', workerId: id });
  const view: LiveView = {
    id, el, keys, fit,
    frame(f: LiveFrame) {
      if (!alive) return;
      if (term.cols !== f.cols || term.rows !== f.rows) { term.resize(f.cols, f.rows); fit(); }
      // Disable stdin while replaying, so escape-sequence replies cannot become commands.
      term.options.disableStdin = true;
      // A full frame starts from a reset terminal (ESC c), in turn with the frames before it, and nothing is painted until the hold is let go.
      // The boss's herdr keeps its request for the mouse, so its clicks come back (herdrClick); a pane's doesn't (replay.ts).
      term.write(`${f.full ? '\x1bc' : ''}\x1b[?2026h${(boss ? f.data : stripMouse(f.data)).replace(SYNC_MARKS, '')}`, () => {
        if (!alive) return;
        if (!ready) { ready = true; fit(); if (pendingFind) { startFind(pendingFind); pendingFind = undefined; } }
        refresh();
      });
      const now = performance.now();
      holdSince ||= now;
      clearTimeout(hold);
      hold = setTimeout(letGo, Math.max(0, Math.min(HOLD_QUIET_MS, holdSince + HOLD_MAX_MS - now)));
    },
    find(f: TerminalFind) {
      if (ready) startFind(f); else pendingFind = f;
    },
    scrolled(lines: number) {
      away = lines;
      el.dataset.away = String(away);
      latest.classList.toggle('hidden', !away);
    },
    disconnected(reason: 'unavailable' | 'input' | 'slow') {
      ready = false; refresh();
      opts.status(reason === 'input' ? tr('Input failed. Close and reopen the terminal.') : tr('Terminal disconnected. Close and reopen to reconnect.'), true);
    },
    imaged(msg) {
      if (!msg.ok) toast(msg.reason === 'type' ? tr('Only PNG, JPEG, GIF and WebP images can be pasted.') : msg.reason === 'size' ? tr('The image is larger than 8 MB.') : tr('The image could not be sent to the terminal.'), 'warn');
    },
    // A hidden herdr is opened again only when its window is: until then the server has nothing to send it.
    reconnect() { ready = false; refresh(); opts.status('', false); if (!hidden) net.send({ t: 'live.open', workerId: id }); },
    typing(on: boolean) { typing = on && !demo; refresh(); if (typing) term.focus(); },
    shown(on: boolean) {
      if (!alive || !boss || hidden === !on) return;
      hidden = !on;
      if (hidden) {
        typing = false; refresh(); term.blur();
        net.send({ t: 'live.visible', workerId: id, visible: false });
        return;
      }
      typing = true; refresh(); opts.status('', false); fit();
      // Opened again rather than only shown: an employee's terminal closing (live.close) or a reconnect has the
      // server forget this page, and live.open does what live.visible true does when it hasn't.
      net.send({ t: 'live.open', workerId: id });
      term.focus();
    },
    dispose() {
      if (!alive) return;
      alive = false; stopFind(); clearTimeout(hold); resize.disconnect(); window.removeEventListener('resize', onWindow); clearTimeout(sizing);
      if (wheelFrame) cancelAnimationFrame(wheelFrame);
      if (growing) cancelAnimationFrame(growing);
      term.dispose(); el.remove();
      // The boss's herdr lets go of its screen without live.close, which would also close an employee's terminal.
      net.send(boss ? { t: 'live.visible', workerId: id, visible: false } : { t: 'live.close' });
      if (current === view) current = undefined;
      if (kept === view) kept = undefined;
    },
  };
  if (boss) kept = view; else current = view;
  return view;
}
