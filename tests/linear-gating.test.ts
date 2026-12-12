import test from 'node:test';
import assert from 'node:assert/strict';
import type { LinearBoard } from '../src/shared/linear.js';
import { installLinear } from '../src/client/features/linear/index.js';
import { store } from '../src/client/state/index.js';
import type { Ctx } from '../src/client/core/context.js';

const board = (o: Partial<LinearBoard> = {}): LinearBoard => ({ kind: 'today', title: '今天', url: 'https://linear.app/x', columns: [], readAt: 1, ...o });

/**
 * installLinear on a herdr floor (`floor`, a project's unless told), with a server that answers `reply`, and the north
 * wall's whiteboard and the boss's upstairs that count the pictures put on them.
 */
async function office(t: test.TestContext, reply: LinearBoard, floor = 'herdr-project-a') {
  const keep = { document: Object.getOwnPropertyDescriptor(globalThis, 'document'), window: Object.getOwnPropertyDescriptor(globalThis, 'window'), fetch: globalThis.fetch };
  const g = new Proxy({}, { get: (target, key) => Reflect.get(target, key) ?? (() => ({ width: 10 })) });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { hidden: false, createElement: () => ({ getContext: () => g }) } });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { setInterval: () => 1, clearInterval() {}, open() {} } });
  let asked = 0;
  const urls: string[] = [];
  globalThis.fetch = (async (url: string) => (asked++, urls.push(url), { ok: true, json: async () => reply })) as unknown as typeof fetch;
  t.after(() => {
    for (const k of ['document', 'window'] as const) keep[k] ? Object.defineProperty(globalThis, k, keep[k]!) : Reflect.deleteProperty(globalThis, k);
    globalThis.fetch = keep.fetch;
  });
  store.floors = [{ id: 'herdr-all', addedBy: 'herdr' } as never, { id: 'herdr-project-a', addedBy: 'herdr' } as never];
  store.floor = floor;
  let covers = 0;
  let loftCovers = 0;
  const group = { visible: true };
  const loft = { hanger: { visible: false }, interactable: { off: true } };
  const linear = installLinear({ office: { whiteboard: { group, cover: () => covers++ }, loftWhiteboard: { ...loft, cover: () => loftCovers++ } } } as unknown as Ctx);
  await new Promise((r) => setTimeout(r, 5));
  return { linear, covers: () => covers, asked: () => asked, hung: () => group.visible, urls, loft: () => ({ covers: loftCovers, hung: loft.hanger.visible, usable: !loft.interactable.off }) };
}

const card = { identifier: 'JOS-1', title: '一张卡', url: 'https://linear.app/x/issue/JOS-1' };

test('with a Linear key on the server, a herdr floor\'s whiteboard shows the Linear board', async (t) => {
  const o = await office(t, board({ columns: [{ key: 'todo', label: '待办', cards: [card], total: 1 }] }));
  // The floor's board, and the lobby's for the boss's whiteboard upstairs.
  assert.deepEqual(o.urls.sort(), ['/linear/board?floor=herdr-all', '/linear/board?floor=herdr-project-a']);
  assert.equal(o.linear.showing(), true);
  assert.ok(o.covers() > 0);
  assert.equal(o.hung(), true);
});

test('a herdr floor whose Linear board has no card at all puts the whiteboard away', async (t) => {
  for (const empty of [board({ columns: [{ key: 'todo', label: '待办', cards: [], total: 0 }] }), board({ kind: 'none', columns: [] })]) {
    const o = await office(t, empty);
    assert.equal(o.linear.showing(), true);
    assert.equal(o.hung(), false);
  }
});

test('with no Linear key (the server only has sample cards) the whiteboard stays a drawing board', async (t) => {
  const o = await office(t, board({ sample: true, note: '示例数据' }));
  assert.equal(o.linear.showing(), false);
  assert.equal(o.covers(), 0);
  assert.equal(o.hung(), true);
  // Nor do sample cards go up on the boss's whiteboard: it stays down, with nothing to press E at.
  assert.deepEqual(o.loft(), { covers: 0, hung: false, usable: false });
});

test('the day\'s three things go up on the boss\'s whiteboard upstairs, not on the lobby\'s north wall', async (t) => {
  const o = await office(t, board({ columns: [{ key: 'todo', label: '待办', cards: [card], total: 1 }] }), 'herdr-all');
  // The lobby's north wall is the showcase: its whiteboard isn't Linear's (features/lobby-boards takes it down).
  assert.equal(o.linear.showing(), false);
  assert.equal(o.covers(), 0);
  assert.deepEqual(o.urls, ['/linear/board?floor=herdr-all']);
  assert.deepEqual(o.loft(), { covers: 1, hung: true, usable: true });
});

test('the boss\'s whiteboard upstairs is put away while the day has nothing on it', async (t) => {
  const o = await office(t, board({ columns: [{ key: 'todo', label: '待办', cards: [], total: 0 }] }));
  assert.equal(o.loft().hung, false);
  assert.equal(o.loft().usable, false);
});
