import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { closeAllModals } from '../src/client/ui/dom.js';
import { createBalatroWeb } from '../src/client/features/bossoffice/web.js';

// The web version of Balatro keeps running between visits (2026-10-03, the boss: "don't let it close when I walk
// away"). Closing its window only hides the game and puts it to sleep; J brings back the same page; only Quit ends it.

/** Just enough of a DOM for the game's window: elements that know their parent, classes and attributes. */
class FakeEl {
  parent: FakeEl | null = null;
  children: (FakeEl | string)[] = [];
  className = '';
  attrs: Record<string, string> = {};
  listeners: Record<string, ((e: unknown) => void)[]> = {};
  contentWindow: unknown = null;
  constructor(public tag: string) {}
  setAttribute(k: string, v: string) {
    this.attrs[k] = v;
  }
  getAttribute(k: string) {
    return this.attrs[k] ?? null;
  }
  addEventListener(type: string, fn: (e: unknown) => void) {
    (this.listeners[type] ??= []).push(fn);
  }
  append(...cs: (FakeEl | string)[]) {
    for (const c of cs) {
      if (c instanceof FakeEl) c.parent = this;
      this.children.push(c);
    }
  }
  remove() {
    if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this);
    this.parent = null;
  }
  querySelector() {
    return null;
  }
  focus() {}
  blur() {}
  get classList() {
    const list = () => this.className.split(' ').filter(Boolean);
    return {
      contains: (c: string) => list().includes(c),
      add: (c: string) => void (this.className = [...new Set([...list(), c])].join(' ')),
      remove: (c: string) => void (this.className = list().filter((x) => x !== c).join(' ')),
    };
  }
  /** Every element under this one. */
  all(): FakeEl[] {
    return this.children.flatMap((c) => (c instanceof FakeEl ? [c, ...c.all()] : []));
  }
}

test("closing the Balatro window hides the game and puts it to sleep, and J brings back the same page", async () => {
  const saved = (['document', 'Node', 'window', 'fetch', 'setTimeout'] as const).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)] as const);
  const set = (k: string, value: unknown) => Object.defineProperty(globalThis, k, { configurable: true, writable: true, value });
  const body = new FakeEl('body');
  const modalRoot = new FakeEl('div');
  body.append(modalRoot);
  const calls: string[] = [];
  const gamePage = { officeSleep: () => calls.push('sleep'), officeWake: () => calls.push('wake'), officeSave: (done: () => void) => (calls.push('save'), done()), focus() {}, addEventListener() {} };
  set('Node', FakeEl);
  set('document', {
    hidden: false,
    body,
    getElementById: (id: string) => (id === 'modal-root' ? modalRoot : null),
    createElement: (tag: string) => {
      const el = new FakeEl(tag);
      // A frame has a page while it's in the document.
      if (tag === 'iframe') Object.defineProperty(el, 'contentWindow', { get: () => (attached(el) && el.getAttribute('src') !== 'about:blank' ? gamePage : null) });
      return el;
    },
    exitPointerLock() {},
  });
  set('window', { addEventListener() {}, removeEventListener() {}, focus() {} });
  set('fetch', async () => ({ ok: true, json: async () => ({ ready: true }) }));
  set('setTimeout', (fn: () => void, ms: number) => (ms < 10_000 ? fn() : 0));
  const attached = (el: FakeEl): boolean => (el === body ? true : !!el.parent && attached(el.parent));
  try {
    const web = createBalatroWeb({ keys: { add() {} } } as never);
    await new Promise((r) => setImmediate(r));
    assert.equal(web.ready(), true);

    web.open();
    const frame = body.all().find((el) => el.tag === 'iframe')!;
    assert.ok(frame && attached(frame), 'J opens the game');
    const src = frame.getAttribute('src');

    // Closed the way anything in the office closes its windows (Esc, ✕, walking, another floor).
    closeAllModals();
    assert.ok(attached(frame), 'the game page is still there');
    assert.equal(frame.getAttribute('src'), src, 'and still on the game');
    const layer = body.all().find((el) => el.classList.contains('balatro-layer'))!;
    assert.ok(!layer.classList.contains('shown'), 'hidden');
    assert.deepEqual(calls, ['wake', 'sleep'], 'asleep while hidden');

    // J again: the same frame, woken up.
    web.open();
    assert.equal(body.all().filter((el) => el.tag === 'iframe').length, 1);
    assert.ok(attached(frame) && layer.classList.contains('shown'));
    assert.deepEqual(calls.slice(2), ['wake']);

    // Quit: the run is written back first, then the page goes, and the next J starts a new one.
    const quit = body.all().find((el) => el.classList.contains('balatro-quit'))!;
    quit.listeners.click[0]({});
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(calls.slice(3), ['sleep', 'save']);
    assert.ok(!attached(frame), 'Quit takes the page down');
    web.open();
    const next = body.all().find((el) => el.tag === 'iframe')!;
    assert.ok(next && next !== frame, 'a new game after Quit');
    closeAllModals();
  } finally {
    for (const [k, d] of saved) d ? Object.defineProperty(globalThis, k, d) : Reflect.deleteProperty(globalThis, k);
  }
});

test("asleep, the game's page draws no frames and makes no sound, and writes its saves back", () => {
  const calls: string[] = [];
  const intervals: (() => void)[] = [];
  class FakeAudio {
    state = 'running';
    suspend() {
      this.state = 'suspended';
    }
    resume() {
      this.state = 'running';
    }
  }
  const Module: Record<string, unknown> = {
    pauseMainLoop: () => calls.push('pause'),
    resumeMainLoop: () => calls.push('resume'),
    syncSaves: (done: () => void) => (calls.push('sync'), done()),
  };
  const window: Record<string, unknown> = { AudioContext: FakeAudio };
  vm.runInNewContext(readFileSync(path.join(import.meta.dirname, '../scripts/balatro-web/keep.js'), 'utf8'), {
    window,
    Module,
    setInterval: (fn: () => void) => intervals.push(fn),
  });
  const page = window as { officeSleep(): void; officeWake(): void; AudioContext: new () => FakeAudio };
  const frame = Module.preMainLoop as () => boolean;
  // The game running, with its sound.
  assert.equal(frame(), true);
  const sound = new page.AudioContext();
  assert.ok(sound instanceof FakeAudio);

  page.officeSleep();
  assert.deepEqual(calls, ['pause', 'sync'], 'no more frames, and the saves written back');
  assert.equal(sound.state, 'suspended', 'quiet');
  assert.equal(frame(), false, 'a frame that comes anyway does nothing');
  intervals.forEach((fn) => fn());
  assert.deepEqual(calls, ['pause', 'sync'], 'nothing to write while asleep');

  page.officeWake();
  assert.deepEqual(calls.slice(2), ['resume']);
  assert.equal(sound.state, 'running');
  assert.equal(frame(), true);
  intervals.forEach((fn) => fn());
  assert.deepEqual(calls.slice(3), ['sync'], 'awake, it writes the saves back every few seconds');
});
