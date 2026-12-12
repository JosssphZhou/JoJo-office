import { sceneStructure } from '../src/server/federation/scene.js';
import { lookFromSeed } from '../src/shared/avatar.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { socialCommand, socialEvent, cleanPeer } from '../src/shared/federation/validation.js';
test('federation social boundary never accepts terminal or privileged messages', () => {
  for (const t of [
    'live.input',
    'term.input',
    'live.scroll',
    'term.resize',
    'desk.reply',
    'worker.spawn',
    'boss.herdr',
    '__proto__',
    'cabinet.play',
    'cabinet.leave',
    'cabinet.frame',
    'cabinet',
  ]) {
    assert.equal(socialCommand({ t, data: 'secret', workerId: 'pane' }), undefined);
    assert.equal(socialEvent({ t, data: 'secret' }), undefined);
  }
  assert.equal(socialCommand({ t: 'chat', text: 'hello' })?.t, 'chat');
  assert.equal(socialEvent({ t: 'peer.leave', id: 'peer' })?.t, 'peer.leave');
  assert.equal(cleanPeer({ id: 'x', name: 'x', x: Infinity, y: 0, z: 0, rotY: 0 }), undefined);
});

test('roof/lite identity survives and dynamic elapsed/toys do not change scene revision', () => {
  const peer = cleanPeer({
    id: 'local-peer',
    name: 'owner',
    x: 0,
    y: 0,
    z: 0,
    rotY: 0,
    floor: '@roof',
    lite: true,
    look: lookFromSeed('owner'),
  });
  assert.equal(peer?.floor, '@roof');
  assert.equal(peer?.lite, true);
  const scene: any = {
    map: { pick: 'office', custom: [] },
    appearance: { owl: true },
    floors: [
      {
        info: { id: 'real-floor' },
        view: {
          plan: { wing: 0, labels: {} },
          decor: [],
          dog: { name: 'dog', breed: 'pup', coat: 1, elapsed: 0 },
          ball: { x: 0 },
        },
      },
    ],
  };
  const before = sceneStructure(scene);
  scene.floors[0].view.dog.elapsed = 900;
  scene.floors[0].view.ball.x = 30;
  assert.equal(sceneStructure(scene), before);
  scene.floors[0].view.plan.wing = 1;
  assert.notEqual(sceneStructure(scene), before);
});

test('public peer state preserves safe rooftop props and drops invalid values', () => {
  const base = { id: 'owner', name: 'owner', x: 0, y: 0, z: 0, rotY: 0 };
  const valid = cleanPeer({ ...base, drink: 'beer', throwing: 'darts' });
  assert.equal(valid?.drink, 'beer');
  assert.equal(valid?.throwing, 'darts');
  const invalid = cleanPeer({ ...base, drink: 'file:///secret', throwing: 'terminal' });
  assert.equal(invalid?.drink, undefined);
  assert.equal(invalid?.throwing, undefined);
});
