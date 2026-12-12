import test from 'node:test';
import assert from 'node:assert/strict';
import { LOFT } from '../src/shared/layout.js';
import { setLanguage } from '../src/client/i18n/index.js';
import { installBossOffice } from '../src/client/features/bossoffice/index.js';

// The boss's computer in the loft has one thing on it (2026-10-03): J opens the web version of Balatro. E's
// Minesweeper and U's Balatro in its own window are built but switched off.

/** Just enough of a DOM for the hint's spans: elements that keep their text. */
class FakeNode {
  text = '';
  className = '';
  setAttribute() {}
  addEventListener() {}
  append(c: FakeNode | string) {
    this.text += typeof c === 'string' ? c : c.text;
  }
}

test("the boss's computer offers J for Balatro and nothing else, and a click on its monitor opens Balatro", async () => {
  const saved = (['document', 'Node', 'window', 'fetch', 'setTimeout'] as const).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)] as const);
  const set = (k: string, value: unknown) => Object.defineProperty(globalThis, k, { configurable: true, writable: true, value });
  set('Node', FakeNode);
  set('document', { hidden: false, createElement: () => new FakeNode(), exitPointerLock() {} });
  set('window', {});
  // The browser build is there.
  set('fetch', async () => ({ ok: true, json: async () => ({ ready: true }) }));
  // The page asks again a minute later; not in a test.
  set('setTimeout', () => 0);
  setLanguage('zh-CN');
  try {
    const keys: string[] = [];
    const kinds: Record<string, { hint(): { parts: FakeNode[] }; use(it: unknown, k: string): void }> = {};
    const desk = { interactable: { kind: 'bossoffice', x: 0, y: LOFT.y, z: 0 }, screen: { material: { map: null } }, idle: { texture: {}, tick() {} } };
    const ctx = {
      office: { bossDesk: desk },
      player: { seat: null, pos: { x: 0, y: LOFT.y, z: 0 } },
      keys: { bind: (b: { code: string }) => keys.push(b.code), add() {} },
      interactions: { define: (kind: string, d: (typeof kinds)[string]) => (kinds[kind] = d) },
      ticks: { add() {} },
      messages: { on() {} },
    };
    let minesweeper = 0;
    // The boss's herdr is off (features.bossHerdr): E stays Balatro's.
    const computer = installBossOffice(ctx as never, { arcade: { play: () => minesweeper++ } as never, terminal: { mount: async () => undefined } })!;
    await new Promise((r) => setImmediate(r));

    assert.deepEqual(keys, ['KeyJ']);
    assert.deepEqual(kinds.bossoffice.hint().parts.map((p) => p.text), ['J小丑牌']);
    // Sitting in the boss's chair: the chair's E is for getting up, not Minesweeper (features/seating).
    assert.equal(computer.minesweeper(), false);
    assert.deepEqual(computer.keys().map((k) => (k as unknown as FakeNode).text), ['J小丑牌']);
    // E at the monitor, or a click on it, opens Balatro, not Minesweeper.
    let opened = 0;
    (globalThis as unknown as { window: { __bossOffice: { web: { open(): void } } } }).window.__bossOffice.web.open = () => opened++;
    kinds.bossoffice.use(desk.interactable, 'E');
    assert.equal(minesweeper, 0);
    assert.equal(opened, 1);
  } finally {
    for (const [k, d] of saved) d ? Object.defineProperty(globalThis, k, d) : Reflect.deleteProperty(globalThis, k);
  }
});
