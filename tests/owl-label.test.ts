// What hangs over the owl (client/features/owl/news.ts): a small envelope while it brings you a reply, and
// nothing else. No key cap in any state: on its perch, out on an errand, called back off it with the call
// key, sent home, or bringing a reply; what the call key does is the help window's to say (ui/help.ts). The
// owl is installed for real, with the office around it faked and a canvas that draws nothing but notes the
// words written on it and the outlines of the icons drawn on it.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import type { OwlView } from '../src/shared/protocol/owl.js';
import type { WorkerInfo } from '../src/shared/protocol.js';

// The page's word that the owl is on and who the boss is (only the boss's page is brought a reply), before the client's features are read.
(globalThis as Record<string, unknown>).window = { __OFFICE_FEATURES__: { owl: true, king: 'Demo Boss' } };
const { installOwl } = await import('../src/client/features/owl/index.js');
const { PERCH_SPOT } = await import('../src/client/features/owl/world.js');
const { Interactions, Keys, Ticks, Usables } = await import('../src/client/core/registry.js');
const { store } = await import('../src/client/state/index.js');
const { iconNodes } = await import('../src/client/ui/kit/icons.js');

const main = { id: 'herdr:w1:pM', kind: 'agent', deskId: '', name: '主对话', color: '#fff', status: 'working', acked: true, createdBy: 'herdr', createdAt: 0 } as WorkerInfo;
const owlView = (o: Partial<OwlView> = {}): OwlView => ({ workerId: main.id, worker: main, waiting: false, trip: null, ...o });

/** The words written on a canvas, and the outline of each icon shape drawn on one (a Path2D's path data). */
const written: string[] = [];
const outlines: string[] = [];
const canvas2d = new Proxy({
  fillText: (text: string) => void written.push(text),
  strokeText: (text: string) => void written.push(text),
  measureText: (text: string) => ({ width: text.length * 20 }),
}, { get: (target, key) => Reflect.get(target, key) ?? (() => {}) });
/** Node has no Path2D, and scene-icon.ts draws no icon without one. */
class Outline {
  constructor(d?: unknown) {
    if (typeof d === 'string') outlines.push(d);
  }
  addPath() {}
  arc() {}
  ellipse() {}
  roundRect() {}
  moveTo() {}
  lineTo() {}
  closePath() {}
}

/** The owl in a faked office with you out in the hall: its debug handle (window.__owl), the frames, the keys, the labels in the scene and the cards opened. */
function office(t: test.TestContext) {
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: () => ({ getContext: () => canvas2d }), hasFocus: () => true } });
  (globalThis as Record<string, unknown>).Path2D = Outline;
  t.after(() => {
    if (saved) Object.defineProperty(globalThis, 'document', saved);
    else Reflect.deleteProperty(globalThis, 'document');
    Reflect.deleteProperty(globalThis, 'Path2D');
  });
  written.length = 0;
  outlines.length = 0;
  store.profile = { ...store.profile, name: 'Demo Boss' };
  const ticks = new Ticks();
  const keys = new Keys();
  const scene = new THREE.Scene();
  const you = { root: new THREE.Object3D(), rig: { armL: new THREE.Object3D() } };
  you.root.position.set(-4, 0, -2);
  const opened: string[] = [];
  let card: string | undefined;
  const staffCard = { open: (id: string) => void (opened.push(id), (card = id)), openId: () => card };
  const ctx = {
    scene,
    ticks,
    keys,
    interactions: new Interactions<never>(),
    usables: new Usables<{ kind: string; x: number; z: number; y?: number }, THREE.Object3D>(),
    me: you,
    player: { pos: you.root.position, colliders: [], view: 'third' },
    inOffice: () => true,
    world: () => ({ desks: new Map() }),
    confetti: { burst() {} },
    messages: { on() {} },
    net: { send() {} },
    sound: { owlHoot() {}, owlWhistle() {} },
    settings: { owlKey: 'KeyZ' },
    office: { interactables: [] },
  };
  installOwl(ctx as never, { peers: { remotes: new Map() }, staffCard, pointer: { target: () => null }, worlds: { officeShape: () => 0 } } as never);
  const owl = (window as unknown as { __owl: { call: { phase: string }; model: { root: THREE.Object3D } } }).__owl;
  // The call is stamped with the page's clock (summon.ts): the frames' clock starts there and runs ahead of it.
  let now = performance.now();
  const frame = () => ticks.run({ dt: 1 / 60, now: (now += 1000 / 60) } as never);
  const frames = (n: number) => {
    for (let i = 0; i < n; i++) frame();
  };
  /** Frames until `done`, ten seconds of them at most. */
  const until = (done: () => boolean, what: string) => {
    for (let i = 0; i < 600 && !done(); i++) frame();
    assert.ok(done(), what);
  };
  const press = (code: string) => keys.handle({ code, key: code.slice(-1).toLowerCase(), repeat: false, preventDefault() {} });
  /** The labels in the scene that are drawn now. */
  const labels = () => scene.children.filter((c) => (c as THREE.Sprite).isSprite && c.visible);
  return { owl, frames, until, press, labels, opened };
}

test('no key cap hangs over the owl on its perch, out on an errand, called back off it with the call key, or sent home', (t) => {
  const o = office(t);
  /** Nothing over the owl: no label, and no key cap or words written for one. */
  const bare = (state: string) => {
    assert.deepEqual([...written], [], `${state}: written over the owl`);
    assert.equal(o.labels().length, 0, `${state}: a label over the owl`);
  };
  store.apply({ t: 'owl', owl: owlView() });
  o.frames(30);
  assert.ok(o.owl.model.root.position.distanceTo(PERCH_SPOT.at) < 0.1, 'on its perch');
  bare('on its perch');
  // Four seconds into fetching a letter from the letter slot.
  store.apply({ t: 'owl', owl: owlView({ trip: { id: 7, errand: 'collect', stops: [{ floor: '' }], ms: 12_000, elapsed: 4000 } }) });
  o.frames(30);
  assert.ok(o.owl.model.root.position.distanceTo(PERCH_SPOT.at) > 1, 'out on its errand');
  bare('out on an errand');
  o.press('KeyZ');
  o.until(() => o.owl.call.phase === 'beside', 'called off its errand, it comes to you');
  o.frames(30);
  bare('called over, by you');
  o.press('KeyZ');
  o.until(() => o.owl.call.phase === 'idle', 'the call key again sends it back to its perch');
  bare('sent home');
});

test('bringing a reply, a small envelope hangs over the owl and nothing else, and the call key opens the reply', (t) => {
  const o = office(t);
  store.apply({ t: 'owl', owl: owlView() });
  o.frames(30);
  // The main conversation finishes a turn: a reply, which the owl brings you.
  store.apply({ t: 'owl', owl: owlView({ worker: { ...main, status: 'done' } }) });
  o.until(() => o.owl.call.phase === 'beside', 'it brings you the reply');
  o.frames(30);
  assert.deepEqual([...written], [], 'bringing a reply: written over the owl');
  const [envelope, ...more] = o.labels();
  assert.ok(envelope && more.length === 0, 'one label over it');
  assert.ok(envelope.position.y > o.owl.model.root.position.y, 'hanging over it');
  const mail = iconNodes('mail').nodes.flatMap(([tag, a]) => (tag === 'path' ? [a.d] : []));
  assert.ok(mail.length > 0 && mail.every((d) => outlines.includes(d)), 'the label is the envelope');
  o.press('KeyZ');
  assert.deepEqual(o.opened, [main.id], 'the call key opens the main conversation’s card');
});
