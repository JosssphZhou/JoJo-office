import test from 'node:test';
import assert from 'node:assert/strict';
import { store } from '../src/client/state';
import { toggleFloorMenu, closeFloorMenu } from '../src/client/ui/floormenu';

// Only the DOM primitives this menu uses; render and click handlers are the production ones.
class Element {
  children: (Element | string)[] = [];
  attrs: Record<string, string> = {};
  handlers = new Map<string, () => void>();
  style = {};
  className = '';
  scrollTop = 0;
  classList = { add() {}, remove() {} };
  append(...children: (Element | string)[]) { this.children.push(...children); }
  replaceChildren(...children: (Element | string)[]) { this.children = children; this.scrollTop = 0; }
  setAttribute(key: string, value: string) { this.attrs[key] = value; }
  addEventListener(event: string, fn: () => void) { this.handlers.set(event, fn); }
  remove() {}
  getBoundingClientRect() { return { left: 0, bottom: 20 }; }
  get text(): string { return this.children.map(c => typeof c === 'string' ? c : c.text).join(''); }
}

test('floor updates keep scrolled return button connected until displayed state changes', t => {
  const originals = ['document', 'window', 'Node'].map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)] as const);
  const body = new Element();
  Object.assign(globalThis, { Node: Element, document: { body, createElement: () => new Element(), createElementNS: () => new Element() }, window: { addEventListener() {}, removeEventListener() {} } });
  const saved = { floor: store.floor, floors: store.floors, peers: store.peers };
  t.after(() => { closeFloorMenu(); Object.assign(store, saved); for (const [k, d] of originals) { if (d) Object.defineProperty(globalThis, k, d); else Reflect.deleteProperty(globalThis, k); } });
  store.floor = 'herdr-all';
  store.floors = Array.from({ length: 11 }, (_, i) => ({ id: i ? `floor-${i}` : 'herdr-all', name: `Office ${i}`, dir: '', addedBy: 'herdr', addedAt: 0, palette: i, workers: 0, busy: 0, waiting: 0, people: 0 }));
  store.peers = new Map();
  let downstairs = true, destination = '';
  const options = { go: (id: string) => { destination = id; }, elevator() {}, roof() {}, garage() {}, downstairs: () => downstairs };
  toggleFloorMenu(new Element() as unknown as HTMLElement, options);
  const menu = body.children[0] as Element;
  const lobby = menu.children.find(c => c instanceof Element && c.text.includes('大厅')) as Element;
  assert.ok(lobby);
  assert.equal(lobby.attrs.disabled, undefined);
  menu.scrollTop = 450;
  for (let i = 0; i < 30; i++) { store.floors = store.floors.map(f => ({ ...f })); store.emit('floors'); store.emit('peers'); }
  assert.ok(menu.children.includes(lobby), 'unchanged snapshots must not replace the button under the pointer');
  assert.equal(menu.scrollTop, 450);
  lobby.handlers.get('click')!();
  assert.equal(destination, 'herdr-all', 'the original return button remains usable');
  toggleFloorMenu(new Element() as unknown as HTMLElement, options);
  const reopened = body.children.at(-1) as Element;
  const oldButton = reopened.children[2];
  reopened.scrollTop = 450;
  store.floors[0].people = 2;
  store.emit('floors');
  assert.notEqual(reopened.children[2], oldButton, 'a displayed count change refreshes the menu');
  assert.equal(reopened.scrollTop, 450, 'a necessary refresh preserves the scroll position');
  store.floors[1].cloning = true;
  store.floors[1].clone = { step: 'Downloading', percent: 10 };
  store.emit('floors');
  assert.match(reopened.text, /Downloading 10%/);
  store.floors[1].clone.percent = 64;
  store.emit('floors');
  assert.match(reopened.text, /Downloading 64%/, 'percentage-only progress updates remain visible');
  assert.doesNotMatch(reopened.text, /Downloading 10%/);
  downstairs = false;
  store.emit('peers');
  const nowHere = reopened.children.find(c => c instanceof Element && c.text.includes('大厅')) as Element;
  assert.equal(nowHere.attrs.disabled, '', 'arrival upstairs updates the same-floor availability');
});
