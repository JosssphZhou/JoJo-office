import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { features } from '../src/client/core/features.js';
import { Messages, Ticks } from '../src/client/core/registry.js';
import { installKingReactions } from '../src/client/features/king-reactions/index.js';
import { store } from '../src/client/state/index.js';
import { attachKingFace } from '../src/client/world/character/person-king-face.js';

const FILE_OLD = 'a'.repeat(32);
const FILE_NEW = 'b'.repeat(32);

test('the king thinks in the boss chair, is surprised by a new decision and back to thinking, smiles standing, is sleepy dozing', (t) => {
  let clock = 1000;
  t.mock.method(performance, 'now', () => clock);
  features.king = '国王';
  t.after(() => (features.king = ''));

  // A head wearing the real king face, its `set` calls written down.
  const head = new THREE.Object3D();
  const model = new THREE.Object3D();
  model.name = 'king_face';
  head.add(model);
  const face = attachKingFace(model);
  const calls: string[] = [];
  const set = face.set.bind(face);
  face.set = (e) => (calls.push(e), set(e));

  const messages = new Messages<{ t: string }>(() => {});
  const ticks = new Ticks();
  const player = { seat: null as { seatId: string } | null };
  let board: { key: string }[] = [];
  const ctx = {
    messages,
    ticks,
    player,
    me: { rig: { head } },
    net: { onSent() {} },
    plan: () => ({ throne: { id: 'throne' } }),
    activities: { running: () => false },
    voice: { levelOf: () => 0 },
  };
  const parts = {
    staffCard: { openId: () => undefined },
    views: { workerViews: new Map() },
    peers: { remotes: new Map() },
    owl: undefined,
    workBoards: { decisions: () => board },
  };
  store.you = 'me';
  store.floor = 'f1';
  store.away = null;
  installKingReactions(ctx as never, parts as never);
  const tick = (seconds = 0.1) => {
    clock += seconds * 1000;
    ticks.run({ delta: seconds, dt: seconds, t: clock / 1000, now: clock });
  };

  // Arriving: the decision already waiting is not news.
  messages.dispatch({ t: 'welcome', version: 'v1', bossQueue: { items: [{ kind: 'decision', project: 'p', task: 'old', since: 1, file: FILE_OLD }] } } as never);
  tick();
  player.seat = { seatId: 'boss-chair' };
  tick();
  messages.dispatch({ t: 'boss.queue', queue: { items: [
    { kind: 'decision', project: 'p', task: 'old', since: 1, file: FILE_OLD },
    { kind: 'decision', project: 'p', task: 'new', since: 2, file: FILE_NEW },
  ] } } as never);
  tick(1);
  tick(0.6);
  // The same decision showing up on the north wall later on is not a second surprise.
  tick(11);
  board = [{ key: `decision-${FILE_NEW}` }];
  tick();
  player.seat = null;
  tick();
  store.away = { name: '国王', status: { state: 'idle' } } as never;
  store.peers.set('me', { id: 'me', name: '国王' } as never);
  tick();
  tick();

  assert.deepEqual(calls, ['smile', 'think', 'surprise', 'think', 'smile', 'sleepy']);
  store.away = null;
  store.peers.delete('me');
});
