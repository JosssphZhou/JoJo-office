import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { WebSocket } from 'ws';
import { startRoomServer } from '../src/server/room/server.js';
import { roomScene } from './room-fixture.js';
const delay = (ms = 80) => new Promise((r) => setTimeout(r, ms));
async function until(condition: () => boolean) {
  const deadline = Date.now() + 3000;
  while (!condition() && Date.now() < deadline) await delay(10);
  assert.ok(condition(), 'Expected federation event before timeout');
}
async function open(url: string, headers: Record<string, string> = {}) {
  const ws = new WebSocket(url, { headers }),
    messages: any[] = [];
  ws.on('message', (raw) => messages.push(JSON.parse(raw.toString())));
  await new Promise<void>((ok, no) => {
    ws.once('open', ok);
    ws.once('error', no);
  });
  return { ws, messages, send: (message: unknown) => ws.send(JSON.stringify(message)) };
}
const peer = (floor = 'real-project') => ({
  id: 'original-local-owner',
  name: 'Original owner',
  look: { skin: 0, hair: 0, style: 0 },
  color: '#123456',
  x: 4,
  y: 0,
  z: 8,
  rotY: 1,
  moving: false,
  voice: true,
  muted: false,
  sharing: false,
  floor,
});
test('one original owner shares exact scene, movement, RTC and social state; work clears offline while scene survives restart', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'room-federation-'));
  writeFileSync(path.join(dir, 'index.html'), '<head></head>');
  writeFileSync(path.join(dir, 'room.html'), '<head></head>');
  let app = await startRoomServer({ stateDir: dir, publicDir: dir, port: 0, secureCookies: false });
  const sockets: WebSocket[] = [];
  try {
    let origin = `http://127.0.0.1:${app.port}`;
    let wsOrigin = origin.replace('http', 'ws');
    const source = await open(wsOrigin + '/room/federation', { authorization: `Bearer ${app.store.publisherToken}` });
    sockets.push(source.ws);
    source.send({ type: 'federation.hello', version: 1, epoch: 'generation-one' });
    source.send({ type: 'federation.scene', epoch: 'generation-one', revision: 1, scene: roomScene() });
    source.send({ type: 'federation.peers', epoch: 'generation-one', peers: [peer()] });
    await until(() => source.messages.some((m) => m.type === 'federation.state'));
    assert.equal(source.messages[0].type, 'federation.ready');
    assert.equal(
      source.messages.some((m) => m.type === 'federation.state' && m.to === peer().id),
      true,
    );
    const member = app.store.join(app.store.invite('friend').token, 'Friend');
    const friend = await open(wsOrigin + '/ws?floor=real-project', { origin, cookie: `office_room=${member.token}` });
    sockets.push(friend.ws);
    await until(() => friend.messages.some((m) => m.t === 'welcome'));
    const welcome = friend.messages.find((m) => m.t === 'welcome'),
      friendId = welcome.you;
    assert.equal(friendId, 'room:' + member.member.id);
    assert.equal(welcome.peers.filter((p: any) => p.id === peer().id).length, 1);
    assert.equal(welcome.peers.find((p: any) => p.id === peer().id).x, 4);
    assert.deepEqual(
      welcome.floors.map((f: any) => f.id),
      ['herdr-all', 'real-project'],
    );
    assert.deepEqual(welcome.plan, roomScene().floors[1].view.plan);
    const work = {
      type: 'federation.work',
      epoch: 'generation-one',
      seq: 1,
      floors: [
        {
          floorId: 'real-project',
          workers: [
            {
              id: 'original:worker',
              deskId: 'table-1-head',
              name: 'Private worker',
              topic: 'work-private-secret',
              status: 'working',
            },
          ],
          screens: { 'original:worker': { snapshot: 'terminal-private-secret', cols: 80, rows: 24 } },
        },
      ],
    };
    source.send(work);
    await delay();
    assert.equal(JSON.stringify(friend.messages).includes('work-private-secret'), false);
    const founderMember = app.store.join(app.store.invite('cofounder').token, 'Founder'),
      founder = await open(wsOrigin + '/ws?floor=real-project', {
        origin,
        cookie: `office_room=${founderMember.token}`,
      });
    sockets.push(founder.ws);
    await delay();
    assert.equal(founder.messages.find((m) => m.t === 'welcome').workers[0].deskId, 'table-1-head');
    friend.send({ t: 'move', x: 15, y: 0, z: 9, rotY: 0, moving: true });
    await delay();
    assert.equal(
      source.messages.some(
        (m) =>
          m.type === 'federation.event' && m.event.t === 'peer.move' && m.event.id === friendId && m.event.x === 15,
      ),
      true,
    );
    source.send({
      type: 'federation.social',
      epoch: 'generation-one',
      from: peer().id,
      message: { t: 'move', x: 21, y: 0, z: 10, rotY: 0, moving: true },
    });
    await delay();
    assert.equal(
      friend.messages.some((m) => m.t === 'peer.move' && m.id === peer().id && m.x === 21),
      true,
    );
    friend.send({ t: 'rtc', to: peer().id, data: { offer: 'friend-offer' } });
    await delay();
    assert.equal(
      source.messages.some(
        (m) => m.type === 'federation.event' && m.to === peer().id && m.event.t === 'rtc' && m.event.from === friendId,
      ),
      true,
    );
    source.send({
      type: 'federation.social',
      epoch: 'generation-one',
      from: peer().id,
      message: { t: 'rtc', to: friendId, data: { answer: 'owner-answer' } },
    });
    await delay();
    assert.equal(
      friend.messages.some((m) => m.t === 'rtc' && m.from === peer().id && m.data.answer === 'owner-answer'),
      true,
    );
    friend.send({ t: 'rtc', to: 'forged-destination', data: { marker: 'never-forward-this' } });
    friend.send({ t: 'live.input', workerId: 'original:worker', data: 'forbidden-input-marker' });
    await delay();
    assert.equal(JSON.stringify(source.messages).includes('never-forward-this'), false);
    assert.equal(JSON.stringify(source.messages).includes('forbidden-input-marker'), false);
    source.send({ type: 'federation.social', epoch: 'generation-one', from: peer().id, message: { t: 'ball.take' } });
    await delay();
    assert.equal(app.ctx.floors.get('real-project')!.court.state().holder, peer().id);
    assert.equal(
      friend.messages.some((m) => m.t === 'ball' && m.ball.holder === peer().id),
      true,
    );
    const beforeEnter = friend.messages.filter((m) => m.t === 'floor.enter').length,
      version = app.scene.version();
    source.send({ type: 'federation.scene', epoch: 'generation-one', revision: 2, scene: roomScene() });
    source.send({
      type: 'federation.ambient',
      epoch: 'generation-one',
      floors: [{ floorId: 'real-project', dog: null, cat: null }],
    });
    await delay();
    assert.equal(app.scene.version(), version);
    assert.equal(app.ctx.floors.get('real-project')!.court.state().holder, peer().id);
    assert.equal(friend.messages.filter((m) => m.t === 'floor.enter').length, beforeEnter);
    friend.send({ t: 'floor.go', floor: 'herdr-all' });
    await delay();
    assert.equal(
      source.messages.some(
        (m) =>
          m.type === 'federation.event' &&
          m.event.t === 'peer.update' &&
          m.event.peer.id === friendId &&
          m.event.peer.floor === 'herdr-all',
      ),
      true,
    );
    source.send({ type: 'federation.peers', epoch: 'generation-one', peers: [peer('herdr-all')] });
    await delay();
    assert.equal(
      friend.messages.some((m) => m.t === 'peer.update' && m.peer.id === peer().id && m.peer.floor === 'herdr-all'),
      true,
    );
    assert.equal(
      source.messages.some((m) => m.type === 'federation.state' && m.floorId === 'herdr-all'),
      true,
    );
    const replacement = await open(wsOrigin + '/ws?floor=herdr-all', { origin, cookie: `office_room=${member.token}` });
    sockets.push(replacement.ws);
    await delay();
    assert.equal(replacement.messages.find((m) => m.t === 'welcome').you, friendId);
    assert.equal([...app.ctx.clients.values()].filter((c) => c.id === friendId).length, 1);
    source.ws.close();
    await delay();
    assert.equal(
      replacement.messages.some((m) => m.t === 'peer.leave' && m.id === peer().id),
      true,
    );
    assert.equal(app.source.workers('real-project').length, 0);
    assert.equal(app.ctx.floors.size, 2);
    const saved = readFileSync(path.join(dir, 'scene.json'), 'utf8');
    assert.equal(saved.includes('work-private-secret'), false);
    assert.equal(saved.includes('terminal-private-secret'), false);
    for (const socket of sockets) socket.terminate();
    app.shutdown();
    await delay();
    app = await startRoomServer({ stateDir: dir, publicDir: dir, port: 0, secureCookies: false });
    origin = `http://127.0.0.1:${app.port}`;
    wsOrigin = origin.replace('http', 'ws');
    const afterRestart = await open(wsOrigin + '/ws?floor=real-project', {
      origin,
      cookie: `office_room=${founderMember.token}`,
    });
    sockets.push(afterRestart.ws);
    await delay();
    const after = afterRestart.messages.find((m) => m.t === 'welcome');
    assert.equal(after.floor, 'real-project');
    assert.deepEqual(after.plan, roomScene().floors[1].view.plan);
    assert.deepEqual(after.workers, []);
    assert.equal(
      after.peers.some((p: any) => p.id === peer().id),
      false,
    );
    const second = await open(wsOrigin + '/room/federation', { authorization: `Bearer ${app.store.publisherToken}` });
    sockets.push(second.ws);
    second.send({ type: 'federation.hello', version: 1, epoch: 'generation-two' });
    second.send({ type: 'federation.scene', epoch: 'generation-two', revision: 1, scene: roomScene() });
    second.send({ type: 'federation.peers', epoch: 'generation-two', peers: [peer()] });
    await delay();
    assert.equal(app.federation.extraPeers().length, 1);
    second.send({ ...work, epoch: 'generation-one' });
    await delay();
    assert.equal(app.source.workers('real-project').length, 0);
    assert.equal(second.ws.readyState, WebSocket.CLOSED);
    const obsolete = new WebSocket(wsOrigin + '/room/publisher', {
      headers: { authorization: `Bearer ${app.store.publisherToken}` },
    });
    await assert.rejects(
      new Promise<void>((ok, no) => {
        obsolete.once('open', ok);
        obsolete.once('error', no);
      }),
      /410/,
    );
  } finally {
    for (const socket of sockets) socket.terminate();
    app.shutdown();
    await delay();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('new members arrive with the original owner, explicit floors survive and offline arrival uses the real lobby', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'room-arrival-'));
  const app = await startRoomServer({ stateDir: dir, publicDir: dir, port: 0, secureCookies: false });
  const sockets: WebSocket[] = [];
  try {
    const origin = `http://127.0.0.1:${app.port}`;
    const wsOrigin = origin.replace('http', 'ws');
    const source = await open(wsOrigin + '/room/federation', { authorization: `Bearer ${app.store.publisherToken}` });
    sockets.push(source.ws);
    const scene = roomScene();
    scene.floors.unshift({
      ...scene.floors[1],
      info: { ...scene.floors[1].info, id: 'herdr-castle' },
      view: { ...scene.floors[1].view, floor: 'herdr-castle' },
    });
    source.send({ type: 'federation.hello', version: 1, epoch: 'arrival' });
    source.send({ type: 'federation.scene', epoch: 'arrival', revision: 1, scene });
    source.send({ type: 'federation.peers', epoch: 'arrival', peers: [peer()] });
    await until(() => source.messages.some((m) => m.type === 'federation.state'));
    async function arrive(query = '') {
      const member = app.store.join(app.store.invite('friend').token, 'Friend');
      const client = await open(wsOrigin + '/ws' + query, { origin, cookie: `office_room=${member.token}` });
      sockets.push(client.ws);
      await until(() => client.messages.some((m) => m.t === 'welcome'));
      return client.messages.find((m) => m.t === 'welcome').floor;
    }
    assert.equal(await arrive(), 'real-project');
    assert.equal(await arrive('?floor=herdr-all'), 'herdr-all');
    source.send({ type: 'federation.peers', epoch: 'arrival', peers: [peer('herdr-all')] });
    await until(() => app.federation.extraPeers()[0]?.floor === 'herdr-all');
    assert.equal(await arrive(), 'herdr-all');
    source.ws.close();
    await until(() => !app.federation.online);
    assert.equal(await arrive(), 'herdr-all');
    assert.equal(await arrive('?floor=real-project'), 'real-project');
  } finally {
    for (const ws of sockets) ws.terminate();
    app.shutdown();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('an authorized terminal opened before its first frame receives that frame without reopening', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'room-first-frame-'));
  const app = await startRoomServer({ stateDir: dir, publicDir: dir, port: 0, secureCookies: false });
  const sockets: WebSocket[] = [];
  try {
    const origin = `http://127.0.0.1:${app.port}`;
    const wsOrigin = origin.replace('http', 'ws');
    const source = await open(wsOrigin + '/room/federation', { authorization: `Bearer ${app.store.publisherToken}` });
    sockets.push(source.ws);
    source.send({ type: 'federation.hello', version: 1, epoch: 'first-frame' });
    source.send({ type: 'federation.scene', epoch: 'first-frame', revision: 1, scene: roomScene() });
    await until(() => !!app.scene.value);
    const member = app.store.join(app.store.invite('cofounder').token, 'Founder');
    const viewer = await open(wsOrigin + '/ws?floor=real-project', { origin, cookie: `office_room=${member.token}` });
    sockets.push(viewer.ws);
    await until(() => viewer.messages.some((m) => m.t === 'welcome'));
    const work = {
      type: 'federation.work',
      epoch: 'first-frame',
      seq: 1,
      floors: [
        {
          floorId: 'real-project',
          workers: [{ id: 'delayed-worker', deskId: 'table-1-head', name: 'Delayed', status: 'working' }],
          screens: {},
        },
      ],
    };
    viewer.send({ t: 'live.open', workerId: 'unknown-worker' });
    source.send(work);
    await until(() => viewer.messages.some((m) => m.t === 'worker.update'));
    assert.equal(app.ctx.clients.get('room:' + member.member.id)?.live, undefined);
    viewer.send({ t: 'live.open', workerId: 'delayed-worker' });
    await delay();
    source.send({
      ...work,
      seq: 2,
      floors: [
        { ...work.floors[0], screens: { 'delayed-worker': { snapshot: 'late-first-frame', cols: 80, rows: 24 } } },
      ],
    });
    await until(() => viewer.messages.some((m) => m.t === 'live.frame' && m.data === 'late-first-frame'));
    viewer.send({ t: 'live.close' });
    await until(() => !app.ctx.clients.get('room:' + member.member.id)?.live);
  } finally {
    for (const ws of sockets) ws.terminate();
    app.shutdown();
    rmSync(dir, { recursive: true, force: true });
  }
});
