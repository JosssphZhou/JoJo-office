// A terminal's window sized by hand (features/live-terminal/place.ts): kept inside a smaller screen, and
// back to the default when the browser won't remember it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { dragRect, fitRect, readRect, saveRect } from '../src/client/features/live-terminal/place.js';
import { frameWindow } from '../src/client/features/live-terminal/frame.js';
import { fitFont } from '../src/client/features/live-terminal/fit.js';
import type { Terminal } from '@xterm/xterm';

test('a window remembered on a big screen shrinks to a smaller one in proportion and comes back inside it', () => {
  // Sized on the Studio, opened on a laptop: 0.72 of it fits across, so it keeps its shape at that.
  assert.deepEqual(fitRect({ x: 500, y: 200, w: 2000, h: 1200 }, { w: 1440, h: 900 }), { x: 0, y: 36, w: 1440, h: 864 });
  // It fits, but hangs off the right and bottom: only moved.
  assert.deepEqual(fitRect({ x: 1000, y: 500, w: 800, h: 600 }, { w: 1440, h: 900 }), { x: 640, y: 300, w: 800, h: 600 });
  // It fits where it is: left alone.
  assert.deepEqual(fitRect({ x: 40, y: 30, w: 1000, h: 700 }, { w: 1440, h: 900 }), { x: 40, y: 30, w: 1000, h: 700 });
});

test('dragging an edge stops at 600 × 400 and at the screen', () => {
  const start = { x: 400, y: 100, w: 900, h: 600 }, view = { w: 1440, h: 900 };
  assert.deepEqual(dragRect(start, { l: true }, 800, 0, view), { x: 700, y: 100, w: 600, h: 600 });
  assert.deepEqual(dragRect(start, { r: true, b: true }, 900, 900, view), { x: 400, y: 100, w: 1040, h: 800 });
  assert.deepEqual(dragRect(start, 'move', -900, 900, view), { x: 0, y: 300, w: 900, h: 600 });
});

test('a browser that will not remember the window opens it at the default, without an error', () => {
  const broken = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); }, removeItem() { throw new Error('denied'); } } as unknown as Storage;
  assert.equal(readRect(() => broken), undefined);
  assert.doesNotThrow(() => saveRect({ x: 0, y: 0, w: 800, h: 600 }, () => broken));
  const kept = new Map<string, string>();
  const memory = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) } as unknown as Storage;
  saveRect({ x: 10, y: 20, w: 800, h: 600 }, () => memory);
  assert.deepEqual(readRect(() => memory), { x: 10, y: 20, w: 800, h: 600 });
  kept.set([...kept.keys()][0], '{"x":1,"y":2,"w":"wide"}');
  assert.equal(readRect(() => memory), undefined, 'what is stored there is not a window');
});

test('the first resize holds 24px before painting, saves only on release, and refits on release and reset', (t) => {
  // Browser boundaries: pointer delivery, animation frames, storage and measured glyph boxes.
  const memory = new Map<string, string>(), frames = new Map<number, FrameRequestCallback>();
  let serial = 0;
  const style = { left: '', top: '', width: '', height: '', removeProperty(key: string) { this[key] = ''; } } as unknown as CSSStyleDeclaration;
  const header = Object.assign(new EventTarget(), { closest: () => null, setPointerCapture() {} });
  const backdrop = Object.assign(new EventTarget(), { dataset: {}, setPointerCapture() {} });
  const win = {
    parentElement: backdrop, querySelector: () => header, style, isConnected: true,
    classList: { add() {}, remove() {} },
    getBoundingClientRect: () => ({ left: parseFloat(style.left) || 300, top: parseFloat(style.top) || 100, width: parseFloat(style.width) || 1000, height: parseFloat(style.height) || 600 }),
  } as unknown as HTMLElement;
  const browser = Object.assign(new EventTarget(), {
    innerWidth: 1600, innerHeight: 900, devicePixelRatio: 2,
    localStorage: { getItem: (key: string) => memory.get(key) ?? null, setItem: (key: string, value: string) => memory.set(key, value), removeItem: (key: string) => memory.delete(key) },
  });
  const doc = {
    body: { append() {} },
    createElement: () => ({ style: { cssText: '' }, textContent: '', remove() {}, getContext: () => null, getBoundingClientRect() {
      const size = Number(/font-size:(\d+)px/.exec(this.style.cssText)![1]);
      return { width: 32 * size * 0.6, height: size };
    } }),
  };
  let frame: ReturnType<typeof frameWindow>;
  t.after(() => frame?.dispose());
  for (const [name, value] of Object.entries({ window: browser, document: doc,
    requestAnimationFrame: (fn: FrameRequestCallback) => { frames.set(++serial, fn); return serial; },
    cancelAnimationFrame: (id: number) => frames.delete(id),
  })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => { if (previous) Object.defineProperty(globalThis, name, previous); else Reflect.deleteProperty(globalThis, name); });
  }
  const pointer = (target: EventTarget, type: string, x = 0, y = 0) => {
    const event = new Event(type);
    Object.assign(event, { button: 0, clientX: x, clientY: y, pointerId: 1 });
    target.dispatchEvent(event);
  };
  const term = { cols: 60, rows: 30, options: { fontFamily: 'monospace' } } as unknown as Terminal;
  const fits: { held: boolean; width: number; font: number }[] = [];
  const refit = () => {
    const width = win.getBoundingClientRect().width;
    const font = fitFont(term, { width, height: 600 }, undefined, true, 24, frame.holdsFont() ? 24 : 12, true).size;
    fits.push({ held: frame.holdsFont(), width, font });
  };
  frame = frameWindow(win, refit);
  pointer(backdrop, 'pointerdown', 300, 400);
  assert.equal(frame.holdsFont(), false, 'a press without movement is not a manual size');
  pointer(backdrop, 'pointermove', 300, 400);
  assert.equal(frame.holdsFont(), false, 'a stationary pointer does not change the sizing mode');
  pointer(backdrop, 'pointermove', 700, 400);
  assert.equal(frame.holdsFont(), true, 'the first movement locks the font before the resize is painted');
  assert.deepEqual(fits, [{ held: true, width: 1000, font: 24 }]);
  assert.equal(readRect(), undefined, 'moving must not persist a rectangle yet');
  for (const fn of frames.values()) fn(0);
  frames.clear();
  refit(); // The browser's ResizeObserver after the painted width changes.
  assert.deepEqual(fits.at(-1), { held: true, width: 600, font: 24 });
  assert.equal(readRect(), undefined);
  pointer(backdrop, 'lostpointercapture');
  assert.deepEqual(readRect(), { x: 700, y: 100, w: 600, h: 600 });
  assert.equal(fits.length, 3, 'release must refit even when it paints the same dimensions');
  assert.deepEqual(fits.at(-1), { held: true, width: 600, font: 24 });
  pointer(header, 'dblclick');
  assert.equal(readRect(), undefined);
  assert.equal(frame.holdsFont(), false);
  assert.equal(fits.length, 4);
  assert.deepEqual(fits.at(-1), { held: false, width: 1000, font: 24 });
});

test('in a portrait window a terminal placed by hand fills the window, cannot be dragged, and is back where it was in landscape', (t) => {
  const memory = new Map<string, string>();
  const style = { left: '', top: '', width: '', height: '', removeProperty(key: string) { this[key] = ''; } } as unknown as CSSStyleDeclaration;
  const classes = new Set<string>();
  const header = Object.assign(new EventTarget(), { closest: () => null, setPointerCapture() {} });
  const backdrop = Object.assign(new EventTarget(), { dataset: {} as Record<string, string>, setPointerCapture() {} });
  const browser = Object.assign(new EventTarget(), {
    innerWidth: 405, innerHeight: 720,
    localStorage: { getItem: (key: string) => memory.get(key) ?? null, setItem: (key: string, value: string) => memory.set(key, value), removeItem: (key: string) => memory.delete(key) },
  });
  // Laid out by the portrait stylesheet when it isn't placed: the whole window, less its margins.
  const win = {
    parentElement: backdrop, querySelector: () => header, style, isConnected: true,
    classList: { add: (c: string) => classes.add(c), remove: (c: string) => classes.delete(c) },
    getBoundingClientRect: () => (style.width ? { left: parseFloat(style.left), top: parseFloat(style.top), width: parseFloat(style.width), height: parseFloat(style.height) } : { left: 8, top: 12, width: browser.innerWidth - 16, height: browser.innerHeight - 24 }),
  } as unknown as HTMLElement;
  let frame: ReturnType<typeof frameWindow> | undefined;
  t.after(() => frame?.dispose());
  for (const [name, value] of Object.entries({ window: browser, requestAnimationFrame: (fn: FrameRequestCallback) => { fn(0); return 1; }, cancelAnimationFrame: () => {} })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => { if (previous) Object.defineProperty(globalThis, name, previous); else Reflect.deleteProperty(globalThis, name); });
  }
  const pointer = (target: EventTarget, type: string, x = 0, y = 0) => target.dispatchEvent(Object.assign(new Event(type), { button: 0, clientX: x, clientY: y, pointerId: 1 }));
  const landscape = { x: 700, y: 100, w: 800, h: 600 };
  saveRect(landscape);
  frame = frameWindow(win);
  assert.deepEqual([style.left, style.width, classes.has('placed')], ['', '', false], 'portrait lays it out across the window');
  assert.equal(frame.holdsFont(), true, 'the font stays 24px and long lines scroll sideways');
  pointer(header, 'pointerdown', 200, 30);
  pointer(header, 'pointermove', 260, 200);
  pointer(header, 'lostpointercapture');
  pointer(backdrop, 'pointerdown', 9, 300);
  pointer(backdrop, 'pointermove', 100, 300);
  pointer(backdrop, 'lostpointercapture');
  pointer(header, 'dblclick');
  assert.equal(style.left, '', 'a drag in portrait moves nothing');
  assert.deepEqual(readRect(), landscape, 'and keeps where it was left in landscape');
  Object.assign(browser, { innerWidth: 1600, innerHeight: 900 });
  browser.dispatchEvent(new Event('resize'));
  assert.deepEqual([style.left, style.top, style.width, style.height, classes.has('placed')], ['700px', '100px', '800px', '600px', true]);
  Object.assign(browser, { innerWidth: 540, innerHeight: 960 });
  browser.dispatchEvent(new Event('resize'));
  assert.deepEqual([style.left, style.width, classes.has('placed')], ['', '', false]);
});
