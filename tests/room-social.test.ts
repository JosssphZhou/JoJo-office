import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WebSocket } from 'ws';
import { startRoomServer } from '../src/server/room/server.js';
import { roomScene } from './room-fixture.js';
import { socialCommand, socialEvent } from '../src/shared/federation/validation.js';
import { STREET_Y } from '../src/shared/layout.js';
async function until(f: () => boolean) {
  const end = Date.now() + 1500;
  while (!f() && Date.now() < end) await new Promise((r) => setTimeout(r, 10));
  assert.ok(f(), 'Expected social message before timeout');
}
async function open(url: string, headers: Record<string, string>) {
  const ws = new WebSocket(url, { headers }),
    messages: any[] = [];
  ws.on('message', (raw) => messages.push(JSON.parse(raw.toString())));
  await new Promise<void>((resolve, reject) => {
    ws.once('open', resolve);
    ws.once('error', reject);
  });
  return { ws, messages, send: (m: unknown) => ws.send(JSON.stringify(m)) };
}
test('real room transports owner and friend pings, keeps work private and permits garage movement', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'room-social-'));
  const app = await startRoomServer({ stateDir: dir, publicDir: dir, port: 0, secureCookies: false });
  const sockets: WebSocket[] = [];
  try {
    const origin = `http://127.0.0.1:${app.port}`,
      wsOrigin = origin.replace('http', 'ws');
    const source = await open(wsOrigin + '/room/federation', { authorization: `Bearer ${app.store.publisherToken}` });
    sockets.push(source.ws);
    const owner = {
      id: 'original-owner',
      name: 'Owner',
      color: '#123456',
      look: { skin: 0, hair: 0, style: 0 },
      x: 4,
      y: 0,
      z: 8,
      rotY: 0,
      moving: false,
      voice: false,
      muted: true,
      sharing: false,
      floor: 'herdr-all',
    };
    source.send({ type: 'federation.hello', version: 1, epoch: 'social' });
    source.send({ type: 'federation.scene', epoch: 'social', revision: 1, scene: roomScene() });
    source.send({ type: 'federation.peers', epoch: 'social', peers: [owner] });
    await until(() => app.federation.extraPeers().length === 1);
    const member = app.store.join(app.store.invite('visitor').token, 'Friend');
    const friend = await open(wsOrigin + '/ws', { origin, cookie: `office_room=${member.token}` });
    sockets.push(friend.ws);
    await until(() => friend.messages.some((m) => m.t === 'welcome'));
    friend.send({ t: 'move', x: 4, y: STREET_Y, z: 8, rotY: 0, moving: true });
    await until(() => source.messages.some((m) => m.event?.t === 'peer.move' && m.event.y === STREET_Y));
    friend.send({ t: 'car.enter', car: 0, seat: 'driver' });
    await until(() => friend.messages.some((m) => m.t === 'cars' && m.answer));
    assert.equal(friend.messages.find((m) => m.t === 'cars' && m.answer).cars[0].driver, 'room:' + member.member.id);
    const otherMember = app.store.join(app.store.invite('visitor').token, 'Other floor');
    const other = await open(wsOrigin + '/ws?floor=real-project', {
      origin,
      cookie: `office_room=${otherMember.token}`,
    });
    sockets.push(other.ws);
    await until(() => other.messages.some((m) => m.t === 'welcome'));
    const ping = { t: 'ping.send', kind: 'danger', at: [4, STREET_Y, 8], target: { type: 'ground' } };
    source.send({ type: 'federation.social', epoch: 'social', from: owner.id, message: ping });
    await until(() => friend.messages.some((m) => m.t === 'ping' && m.from === 'Owner'));
    friend.send({ ...ping, kind: 'assist' });
    await until(() => source.messages.some((m) => m.event?.t === 'ping' && m.event.from === 'Friend'));
    assert.equal(JSON.stringify(friend.messages).includes('private-worker'), false);
    const worker = { id: 'private-worker', name: 'private-title', deskId: 'table-1-head', status: 'working' };
    source.send({
      type: 'federation.work',
      epoch: 'social',
      seq: 1,
      floors: [{ floorId: 'herdr-all', workers: [worker], screens: {} }],
    });
    await until(() => app.source.workers('herdr-all').length === 1);
    await new Promise((r) => setTimeout(r, 310));
    source.send({
      type: 'federation.social',
      epoch: 'social',
      from: owner.id,
      message: { ...ping, target: { type: 'worker', id: worker.id } },
    });
    await until(() => friend.messages.filter((m) => m.t === 'ping' && m.from === 'Owner').length === 2);
    assert.equal(JSON.stringify(friend.messages).includes('private-worker'), false);
    assert.equal(JSON.stringify(friend.messages).includes('private-title'), false);
    other.send({ ...ping, kind: 'vision' });
    await until(() => other.messages.some((m) => m.t === 'ping'));
    assert.equal(other.messages.filter((m) => m.t === 'ping').length, 1);
    assert.equal(other.messages.find((m) => m.t === 'ping').from, 'Other floor');
    assert.equal(
      source.messages.some((m) => m.event?.t === 'ping' && m.event.from === 'Other floor'),
      false,
    );
    assert.equal(
      friend.messages.some((m) => m.t === 'ping' && m.from === 'Other floor'),
      false,
    );
    // Hold the received envelope until the original owner has switched floors, as a delayed receiver would.
    const delayed = source.messages.find((m) => m.event?.t === 'ping' && m.event.from === 'Friend');
    source.send({ type: 'federation.peers', epoch: 'social', peers: [{ ...owner, floor: 'real-project' }] });
    await until(() => app.federation.extraPeers()[0]?.floor === 'real-project');
    assert.equal(delayed.floorId, 'herdr-all');
    assert.notEqual(delayed.floorId, app.federation.extraPeers()[0].floor);
  } finally {
    for (const ws of sockets) ws.terminate();
    app.shutdown();
    rmSync(dir, { recursive: true, force: true });
  }
});
test('federation ping fields are bounded and never carry custom media or work payloads', () => {
  const ping = {
    t: 'ping.send',
    kind: 'danger',
    at: [1, 2, 3],
    target: { type: 'ground' },
    media: '/private.wav',
    title: 'secret',
  };
  assert.deepEqual(socialCommand(ping), { t: 'ping.send', kind: 'danger', at: [1, 2, 3], target: { type: 'ground' } });
  assert.equal(socialCommand({ ...ping, at: [1, NaN, 3] }), undefined);
  assert.equal(socialCommand({ ...ping, kind: 'arbitrary' }), undefined);
  const event = { ...ping, t: 'ping', id: 'public-id', from: 'Friend', ts: 123 };
  assert.deepEqual(socialEvent(event), {
    t: 'ping',
    id: 'public-id',
    from: 'Friend',
    ts: 123,
    kind: 'danger',
    at: [1, 2, 3],
    target: { type: 'ground' },
  });
});
