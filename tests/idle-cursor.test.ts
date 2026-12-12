import test, { mock } from 'node:test';
import assert from 'node:assert/strict';

import type { Ctx } from '../src/client/core/context';
import type { Parts } from '../src/client/core/parts';
import { installIdleCursor } from '../src/client/features/idlecursor/index.js';
import { IDLE_MS } from '../src/client/features/idlecursor/logic.js';
import { closeAllModals, h, openModal } from '../src/client/ui/dom.js';

// In fullscreen the pointer over the scene goes once the mouse has rested (2026-10-03, the boss: "hide the pointer
// in fullscreen"), comes back when it moves or a window opens, and is never hidden out of fullscreen.

/** Just enough of an element: classes, attributes, children and listeners. */
class FakeEl {
  children: unknown[] = [];
  attrs: Record<string, string> = {};
  className = '';
  constructor(public tag: string) {}
  setAttribute(k: string, v: string) { this.attrs[k] = v; }
  hasAttribute(k: string) { return k in this.attrs; }
  toggleAttribute(k: string, on: boolean) { if (on) this.attrs[k] = ''; else delete this.attrs[k]; }
  addEventListener() {}
  append(...cs: unknown[]) { this.children.push(...cs); }
  remove() {}
  querySelector() { return null; }
  focus() {}
  get classList() {
    const list = () => this.className.split(' ').filter(Boolean);
    return {
      contains: (c: string) => list().includes(c),
      add: (c: string) => void (this.className = [...new Set([...list(), c])].join(' ')),
      remove: (c: string) => void (this.className = list().filter((x) => x !== c).join(' ')),
      toggle: (c: string, on: boolean) => void (this.className = on ? [...new Set([...list(), c])].join(' ') : list().filter((x) => x !== c).join(' ')),
    };
  }
}

test('in fullscreen the scene hides the resting pointer, shows it on a move or with a card open, and leaving fullscreen brings it back', () => {
  const saved = (['document', 'Node', 'window'] as const).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)] as const);
  const set = (k: string, value: unknown) => Object.defineProperty(globalThis, k, { configurable: true, writable: true, value });
  mock.timers.enable({ apis: ['setTimeout'] });
  const listeners: Record<string, ((e: unknown) => void)[]> = {};
  const on = (type: string, fn: (e: unknown) => void) => (listeners[type] ??= []).push(fn);
  const fire = (type: string, e: unknown = {}) => listeners[type]?.forEach((fn) => fn(e));
  const modalRoot = new FakeEl('div');
  const html = new FakeEl('html');
  const win = { innerWidth: 1440, innerHeight: 900, screen: { width: 1440, height: 900 }, matchMedia: () => ({ matches: false }), addEventListener: on, removeEventListener() {} };
  const doc = { fullscreenElement: null as unknown, documentElement: html, getElementById: (id: string) => (id === 'modal-root' ? modalRoot : null), createElement: (tag: string) => new FakeEl(tag), addEventListener: on };
  set('Node', FakeEl);
  set('document', doc);
  set('window', win);
  try {
    // Windowed: the page is smaller than the screen.
    win.innerHeight = 820;
    const canvas = new FakeEl('canvas');
    const parts = { emotes: { emoteWheel: { isOpen: false } }, ping: { gesture: { open: false } } } as unknown as Pick<Parts, 'emotes' | 'ping'>;
    installIdleCursor({ canvas } as unknown as Ctx, parts);
    const hidden = () => canvas.classList.contains('cursor-idle');
    const rest = (ms = IDLE_MS) => mock.timers.tick(ms);
    const move = () => fire('pointermove', { pointerType: 'mouse' });

    rest(IDLE_MS * 3);
    assert.equal(hidden(), false, 'windowed, the pointer never goes');

    // The Mac client's window goes fullscreen: it tells the page (see desktop/fullscreen.mjs).
    html.toggleAttribute('data-desktop-fullscreen', true);
    fire('desktop-fullscreen');
    rest(IDLE_MS - 1);
    assert.equal(hidden(), false, 'not before it has rested 2 seconds');
    rest(1);
    assert.equal(hidden(), true, 'fullscreen, nothing open, resting 2 seconds: gone');

    move();
    assert.equal(hidden(), false, 'a move brings it back at once');
    // Dragging the view round: every move keeps it there, with no flicker.
    const flips: boolean[] = [];
    fire('pointerdown', { pointerType: 'mouse' });
    for (let i = 0; i < 30; i++) {
      rest(100);
      move();
      flips.push(hidden());
    }
    assert.deepEqual([...new Set(flips)], [false], 'a drag never hides it');
    rest();
    assert.equal(hidden(), true);
    fire('pointermove', { pointerType: 'touch' });
    assert.equal(hidden(), true, 'a finger is not the mouse');

    // A staff card opens over the scene: the pointer is there for it, however long it rests.
    const card = openModal(h('div.modal.staff-card'));
    assert.equal(hidden(), false, 'opening a card shows it');
    rest(IDLE_MS * 3);
    assert.equal(hidden(), false, 'and keeps it while the card is open');
    card.close();
    assert.equal(hidden(), false);
    rest();
    assert.equal(hidden(), true, 'back in the scene, it goes again once it rests');

    // The emote wheel picks with the mouse too.
    (parts.emotes.emoteWheel as { isOpen: boolean }).isOpen = true;
    move();
    rest(IDLE_MS * 3);
    assert.equal(hidden(), false, 'not while a wheel is open');
    (parts.emotes.emoteWheel as { isOpen: boolean }).isOpen = false;
    move();
    rest();
    assert.equal(hidden(), true);

    // Out of fullscreen it comes straight back and stays.
    html.toggleAttribute('data-desktop-fullscreen', false);
    fire('desktop-fullscreen');
    assert.equal(hidden(), false, 'leaving fullscreen restores it');
    rest(IDLE_MS * 3);
    assert.equal(hidden(), false);

    // The browser's fullscreen, or a client that doesn't say: the page exactly the size of the screen.
    win.innerHeight = 900;
    fire('resize');
    rest();
    assert.equal(hidden(), true, 'a page filling the screen is fullscreen');
    win.innerHeight = 820;
    fire('resize');
    assert.equal(hidden(), false);
    doc.fullscreenElement = html;
    fire('fullscreenchange');
    rest();
    assert.equal(hidden(), true, "the page's own fullscreen");
    doc.fullscreenElement = null;
    fire('fullscreenchange');
    assert.equal(hidden(), false);
  } finally {
    closeAllModals();
    mock.timers.reset();
    for (const [k, d] of saved) d ? Object.defineProperty(globalThis, k, d) : delete (globalThis as Record<string, unknown>)[k];
  }
});
