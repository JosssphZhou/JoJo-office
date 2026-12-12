import test from 'node:test';
import assert from 'node:assert/strict';
import { PING_KINDS } from '../src/shared/ping.js';
import type { ServerMsg } from '../src/shared/protocol.js';

// The prefs and the store keep things in localStorage: stand it in before they're loaded.
const storage = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => void storage.set(k, String(v)), removeItem: (k: string) => void storage.delete(k) },
});
const { PingGesture } = await import('../src/client/features/ping/gesture.js');
const { setPingPrefs, pingPrefs } = await import('../src/client/state/ping-prefs.js');
const { store } = await import('../src/client/state/index.js');

/** ⌥ down at (500, 400), the pointer dragged to `deg` degrees (0 = up, clockwise) and `r` px out, and let go. */
function drag(deg: number, r = 150, enabled = () => true) {
  const g = new PingGesture(enabled);
  const claimed = g.down({ x: 500, y: 400, alt: true, button: 0, locked: false });
  const a = ((deg - 90) * Math.PI) / 180;
  g.move({ x: 500 + Math.cos(a) * r, y: 400 + Math.sin(a) * r, dx: 0, dy: 0 });
  return { g, claimed };
}

test('each of the eight slices sends its own ping, clockwise from the top, where the wheel opened', () => {
  PING_KINDS.forEach((kind, i) => {
    for (const off of [-20, 0, 20]) {
      const { g } = drag(i * 45 + off);
      assert.deepEqual(g.up(), { kind, x: 500, y: 400 }, `${i * 45 + off}° is ${kind}`);
    }
  });
});

test('with the mouse captured, the wheel follows how far the mouse moved, from the middle of the screen', () => {
  const g = new PingGesture(() => true);
  assert.ok(g.down({ x: 720, y: 450, alt: true, button: 0, locked: true }));
  for (let i = 0; i < 10; i++) g.move({ x: 0, y: 0, dx: 15, dy: 0 });
  assert.equal(g.open, true);
  assert.deepEqual(g.up(), { kind: 'onmyway', x: 720, y: 450 });
});

test('letting go in the middle, a right click, Esc or a press with no drag sends nothing', () => {
  const middle = drag(0, 40).g;
  assert.equal(middle.open, true);
  assert.equal(middle.up(), null);
  const right = drag(90).g;
  assert.equal(right.cancel(), true);
  assert.equal(right.up(), null);
  const esc = drag(180).g;
  esc.cancel();
  assert.equal(esc.up(), null);
  const click = new PingGesture(() => true);
  click.down({ x: 10, y: 10, alt: true, button: 0, locked: false });
  click.move({ x: 13, y: 12, dx: 0, dy: 0 });
  assert.equal(click.open, false);
  assert.equal(click.up(), null);
});

test('only ⌥ with the left button starts one', () => {
  const g = new PingGesture(() => true);
  assert.equal(g.down({ x: 0, y: 0, alt: false, button: 0, locked: false }), false);
  assert.equal(g.down({ x: 0, y: 0, alt: true, button: 2, locked: false }), false);
  assert.equal(g.active, false);
});

test('with Show pings off, ⌥ and a drag send nothing and nobody’s ping shows', () => {
  const ping = { t: 'ping', id: 'p1', from: '访客甲', kind: 'danger', at: [1, 0, 2], target: { type: 'ground' }, ts: 1 } as ServerMsg;
  const fired: string[] = [];
  store.on('ping', () => fired.push('ping'));

  setPingPrefs({ show: false });
  assert.equal(JSON.parse(storage.get('agent-office.ping')!).show, false, 'kept in this browser');
  const off = drag(0, 150, () => pingPrefs().show);
  assert.equal(off.claimed, false);
  assert.equal(off.g.up(), null);
  store.apply(ping);
  assert.equal(store.pings.length, 0);
  assert.deepEqual(fired, []);

  setPingPrefs({ show: true });
  assert.equal(drag(0, 150, () => pingPrefs().show).g.up()?.kind, 'danger');
  store.apply(ping);
  assert.equal(store.pings.length, 1);
  assert.deepEqual(fired, ['ping']);
});
