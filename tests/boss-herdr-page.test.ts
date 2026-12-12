import test from 'node:test';
import assert from 'node:assert/strict';
import { LOFT } from '../src/shared/layout.js';
import { setLanguage } from '../src/client/i18n/index.js';
import { features } from '../src/client/core/features.js';
import { modalOpen } from '../src/client/ui/dom.js';
import { keyAction } from '../src/client/features/live-terminal/keys.js';
import { installBossOffice } from '../src/client/features/bossoffice/index.js';
import { installSeating } from '../src/client/features/seating/index.js';
import { SEATING_BY_ID } from '../src/shared/layout.js';
import { Keys } from '../src/client/core/registry.js';

// The boss's computer opens the boss's whole herdr with E (2026-10-03): only where the server has it on and lets
// this page use it, with Esc going to herdr and only ⌘Esc or the ✕ hiding the window, which tells the server.

/** Just enough of a DOM for the hint, the window's layer and the window the office opens for it. */
class FakeNode {
  text = '';
  className = '';
  attrs: Record<string, string> = {};
  children: FakeNode[] = [];
  parent?: FakeNode;
  listeners: Record<string, ((e: unknown) => void)[]> = {};
  style: Record<string, string> = {};
  classList = {
    add: (c: string) => { if (!this.className.split(' ').includes(c)) this.className = `${this.className} ${c}`.trim(); },
    remove: (c: string) => { this.className = this.className.split(' ').filter((x) => x !== c).join(' '); },
    contains: (c: string) => this.className.split(' ').includes(c),
    toggle: (c: string, on?: boolean) => ((on ?? !this.classList.contains(c)) ? this.classList.add(c) : this.classList.remove(c)),
  };
  set textContent(t: string) { this.text = t; }
  setAttribute(k: string, v: string) { this.attrs[k] = v; }
  addEventListener(type: string, fn: (e: unknown) => void) { (this.listeners[type] ??= []).push(fn); }
  append(...cs: (FakeNode | string)[]) {
    for (const c of cs) {
      if (typeof c === 'string') { this.text += c; continue; }
      this.text += c.text;
      c.parent = this;
      this.children.push(c);
    }
  }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this); this.parent = undefined; }
  querySelector() { return null; }
  get offsetHeight() { return 30; }
}

const herdrStatus = '/boss/herdr/status';

async function setUp(status: number) {
  const saved = (['document', 'Node', 'window', 'fetch', 'setTimeout'] as const).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)] as const);
  const set = (k: string, value: unknown) => Object.defineProperty(globalThis, k, { configurable: true, writable: true, value });
  const body = new FakeNode();
  const root = new FakeNode();
  const keydown: ((e: unknown) => void)[] = [];
  const asked: string[] = [];
  set('Node', FakeNode);
  set('document', { hidden: false, body, createElement: () => new FakeNode(), getElementById: (id: string) => (id === 'modal-root' ? root : null), exitPointerLock() {} });
  set('window', {
    innerWidth: 1440, innerHeight: 900, focus() {},
    addEventListener: (type: string, fn: (e: unknown) => void) => { if (type === 'keydown') keydown.push(fn); },
    removeEventListener: (type: string, fn: (e: unknown) => void) => { if (type === 'keydown') keydown.splice(keydown.indexOf(fn), 1); },
  });
  set('fetch', async (url: string) => {
    asked.push(url);
    if (url === herdrStatus) return { ok: status === 200, status, json: async () => (status === 200 ? { ok: true, target: 'boss-herdr', running: false } : { ok: false, error: 'refused' }) };
    return { ok: true, status: 200, json: async () => ({ ready: true }) };
  });
  set('setTimeout', () => 0);
  setLanguage('zh-CN');

  const kinds: Record<string, { hint(it?: unknown): { parts: FakeNode[] }; use(it: unknown, k: string): void }> = {};
  const desk = { interactable: { kind: 'bossoffice', x: 0, y: LOFT.y, z: 0 }, screen: { material: { map: null } }, idle: { texture: {}, tick() {} } };
  const chair = { kind: 'seat', seatId: 'boss-chair', x: 0, y: LOFT.y, z: 1, radius: 1.2 };
  let stood = 0;
  // H is the help's (features/hud), bound before the boss's office is installed, as main.ts does.
  const keys = new Keys();
  let help = 0;
  keys.bind({ code: 'KeyH', run: () => void help++ });
  const ctx = {
    office: { bossDesk: desk },
    player: { seat: null as { seatId: string } | null, pos: { x: 0, y: LOFT.y, z: 0 }, stand: () => { stood++; ctx.player.seat = null; }, sit: (place: { seatId: string }) => { ctx.player.seat = { seatId: place.seatId }; } },
    plan: () => ({ seatingById: SEATING_BY_ID }),
    me: { sit() {} },
    net: { send() {} },
    keys,
    interactions: { define: (kind: string, d: (typeof kinds)[string]) => (kinds[kind] = d) },
    ticks: { add() {} },
    messages: { on() {} },
  };
  const mounts: { id: string; opts: { typing: boolean; leave?(): void } }[] = [];
  const shown: boolean[] = [];
  const view = { shown: (on: boolean) => shown.push(on), dispose() {} };
  const computer = installBossOffice(ctx as never, { arcade: { play() {} } as never, terminal: { mount: async (_parent, id, opts) => (mounts.push({ id, opts }), view as never) } })!;
  // The chair, wired to the computer the way main.ts wires them.
  const seatDeps = { shares: () => [], watchShare() {}, arcade: { play() {} }, gameKeys: () => computer.keys(), minesweeper: () => computer.minesweeper(),
    herdr: () => (computer as { herdr?: () => (() => void) | null }).herdr?.() ?? null, showBar() {}, usable: () => [[chair]] };
  installSeating(ctx as never, seatDeps as never);
  await new Promise((r) => setImmediate(r));
  let balatro = 0;
  (globalThis as unknown as { window: { __bossOffice: { web: { open(): void } } } }).window.__bossOffice.web.open = () => balatro++;
  const restore = () => { for (const [k, d] of saved) d ? Object.defineProperty(globalThis, k, d) : Reflect.deleteProperty(globalThis, k); };
  /** A key pressed in the office, as the window's keydown hands it to ctx.keys (input/keyboard.ts): whether the browser was kept from typing it. */
  const press = (code: string) => {
    let prevented = false;
    keys.handle({ code, key: code.replace(/^Key/, '').toLowerCase(), repeat: false, preventDefault: () => void (prevented = true) });
    return prevented;
  };
  return { kinds, desk, chair, player: ctx.player, stood: () => stood, mounts, shown, asked, keydown, balatro: () => balatro, press, help: () => help, restore };
}

const hintText = (t: Awaited<ReturnType<typeof setUp>>) => t.kinds.bossoffice.hint().parts.map((p) => p.text);
/** The boss's chair's hint (a part left empty, the Minesweeper note that isn't there, dropped). */
const chairHint = (t: Awaited<ReturnType<typeof setUp>>) => t.kinds.seat.hint(t.chair).parts.filter((p) => (p as unknown) !== '').map((p) => p.text);

test("the boss's computer opens the boss's herdr with E; Esc stays in herdr; ⌘Esc hides it and the server is told", async () => {
  features.bossHerdr = true;
  const t = await setUp(200);
  try {
    assert.ok(t.asked.includes(herdrStatus));
    assert.deepEqual(hintText(t), ['老板电脑', 'Eherdr', 'J小丑牌']);

    // E at the monitor: the herdr window, with the terminal of the boss's herdr in it; not Balatro.
    t.kinds.bossoffice.use(t.desk.interactable, 'E');
    await new Promise((r) => setImmediate(r));
    assert.equal(t.balatro(), 0);
    assert.equal(t.mounts.length, 1);
    assert.equal(t.mounts[0].id, 'boss-herdr');
    assert.equal(t.mounts[0].opts.typing, true);
    assert.equal(modalOpen(), true);

    // Esc is herdr's: the window takes no Esc of its own.
    assert.deepEqual(keyAction({ key: 'Escape', code: 'Escape', ctrlKey: false, altKey: false, shiftKey: false, metaKey: false }), { send: 'esc' });
    let stopped = false;
    for (const fn of [...t.keydown]) fn({ key: 'Escape', code: 'Escape', target: { closest: () => null }, preventDefault() {}, stopPropagation: () => (stopped = true) });
    assert.equal(stopped, false);
    assert.equal(modalOpen(), true, 'Esc does not close the herdr window');
    assert.deepEqual(t.shown, []);

    // ⌘Esc is the terminal's way out (keys.ts), and it hides the window: the server stops sending the screen.
    assert.deepEqual(keyAction({ key: 'Escape', code: 'Escape', ctrlKey: false, altKey: false, shiftKey: false, metaKey: true }), { do: 'close' });
    t.mounts[0].opts.leave?.();
    assert.equal(modalOpen(), false);
    assert.deepEqual(t.shown, [false]);

    // E again: the same terminal, shown again, not a new one.
    t.kinds.bossoffice.use(t.desk.interactable, 'E');
    assert.equal(t.mounts.length, 1);
    assert.deepEqual(t.shown, [false, true]);
    t.mounts[0].opts.leave?.();
  } finally {
    features.bossHerdr = false;
    t.restore();
  }
});

test("without the server's yes (a guest, someone signed out) the computer has no E for herdr and E stays Balatro's", async () => {
  features.bossHerdr = true;
  const t = await setUp(403);
  try {
    assert.deepEqual(hintText(t), ['J小丑牌']);
    t.kinds.bossoffice.use(t.desk.interactable, 'E');
    assert.equal(t.mounts.length, 0);
    assert.equal(t.balatro(), 1);
  } finally {
    features.bossHerdr = false;
    t.restore();
  }
});

test('with the switch off the page never asks for the herdr and offers no E for it', async () => {
  const t = await setUp(200);
  try {
    assert.equal(t.asked.includes(herdrStatus), false);
    assert.deepEqual(hintText(t), ['J小丑牌']);
    t.kinds.bossoffice.use(t.desk.interactable, 'E');
    assert.equal(t.mounts.length, 0);
  } finally {
    t.restore();
  }
});

test("sitting in the boss's chair, E opens the boss's herdr and W A S D gets up (third person never faces the monitor)", async () => {
  features.bossHerdr = true;
  const t = await setUp(200);
  try {
    t.player.seat = { seatId: 'boss-chair' };
    assert.deepEqual(t.kinds.seat.hint(t.chair).parts.map((p) => p.text), ['老板椅', '坐着', 'Eherdr', 'J小丑牌', 'W A S D起身']);
    t.kinds.seat.use(t.chair, 'E');
    await new Promise((r) => setImmediate(r));
    assert.equal(t.stood(), 0, 'E in the chair does not get you up');
    assert.equal(t.mounts.length, 1);
    assert.equal(t.mounts[0].id, 'boss-herdr');
    assert.equal(modalOpen(), true);
    t.mounts[0].opts.leave?.();
    // Closing the herdr leaves you in the chair.
    assert.deepEqual(t.player.seat, { seatId: 'boss-chair' });
  } finally {
    features.bossHerdr = false;
    t.restore();
  }
});

test("without the server's yes, E in the boss's chair still gets you up and opens no herdr", async () => {
  features.bossHerdr = true;
  const t = await setUp(403);
  try {
    t.player.seat = { seatId: 'boss-chair' };
    assert.deepEqual(t.kinds.seat.hint(t.chair).parts.map((p) => p.text), ['老板椅', '坐着', 'J小丑牌', 'E起身']);
    t.kinds.seat.use(t.chair, 'E');
    assert.equal(t.stood(), 1);
    assert.equal(t.mounts.length, 0);
  } finally {
    features.bossHerdr = false;
    t.restore();
  }
});

test("standing at the boss's chair, where third person always stands at the desk, H opens the boss's herdr and E still sits you down", async () => {
  features.bossHerdr = true;
  const t = await setUp(200);
  try {
    // The chair is nearer than the monitor wherever you can stand at the desk, and its E sits you down: the herdr has H.
    assert.deepEqual(chairHint(t), ['老板椅', 'Hherdr', 'J小丑牌', 'E坐下']);
    // Shown again, the herdr has the keyboard before the key is done: a key the browser still types would land in it.
    assert.equal(t.press('KeyH'), true, "the H that opens herdr isn't typed into it");
    await new Promise((r) => setImmediate(r));
    assert.equal(t.help(), 0, 'H at the desk is not the help');
    assert.equal(t.mounts.length, 1);
    assert.equal(t.mounts[0].id, 'boss-herdr');
    assert.equal(modalOpen(), true);
    t.mounts[0].opts.leave?.();
    assert.equal(modalOpen(), false);
    assert.equal(t.player.seat, null, 'H leaves you on your feet');
    // E sits you down; sat there, the hint is as before: E for the herdr, and no H.
    t.kinds.seat.use(t.chair, 'E');
    assert.deepEqual(t.player.seat, { seatId: 'boss-chair' });
    assert.deepEqual(chairHint(t), ['老板椅', '坐着', 'Eherdr', 'J小丑牌', 'W A S D起身']);
    // Away from the desk, H is the help again.
    t.player.seat = null;
    t.player.pos.z = 5;
    t.press('KeyH');
    assert.equal(t.help(), 1);
    assert.equal(t.mounts.length, 1);
  } finally {
    features.bossHerdr = false;
    t.restore();
  }
});

test("without the server's yes, the boss's chair offers no herdr and H at the desk is the help", async () => {
  features.bossHerdr = true;
  const t = await setUp(403);
  try {
    assert.deepEqual(chairHint(t), ['老板椅', 'J小丑牌', 'E坐下']);
    t.press('KeyH');
    assert.equal(t.help(), 1);
    assert.equal(t.mounts.length, 0);
  } finally {
    features.bossHerdr = false;
    t.restore();
  }
});
