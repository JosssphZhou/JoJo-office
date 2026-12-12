import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import WebSocket, { WebSocketServer } from 'ws';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { lanOffice } from './support/lan-visitor-office.js';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(f: () => boolean) {
  const end = Date.now() + 6500;
  while (!f() && Date.now() < end) await wait(20);
  assert.ok(f(), 'expected federation traffic');
}
test('original local owner shares actual floors and social channel; LAN guest never becomes owner', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'federation-local-'));
  const token = path.join(dir, 'token');
  writeFileSync(token, 'fixture-token-'.repeat(5), { mode: 0o600 });
  const server = http.createServer(),
    wss = new WebSocketServer({ server });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as { port: number }).port;
  const traffic: any[] = [];
  let cloud: WebSocket | undefined,
    epoch = '';
  wss.on('connection', (socket, req) => {
    cloud = socket;
    assert.equal(req.headers.authorization, 'Bearer ' + 'fixture-token-'.repeat(5));
    socket.on('message', (raw) => {
      const m = JSON.parse(raw.toString());
      traffic.push(m);
      if (m.type === 'federation.hello') {
        epoch = m.epoch;
        socket.send(JSON.stringify({ type: 'federation.ready', epoch, peers: [], iceServers: [] }));
      }
    });
  });
  const oldUrl = process.env.AGENT_OFFICE_FEDERATION_URL,
    oldToken = process.env.AGENT_OFFICE_FEDERATION_TOKEN_FILE;
  process.env.AGENT_OFFICE_FEDERATION_URL = `ws://127.0.0.1:${port}/room/federation`;
  process.env.AGENT_OFFICE_FEDERATION_TOKEN_FILE = token;
  const office = await lanOffice();
  if (oldUrl === undefined) delete process.env.AGENT_OFFICE_FEDERATION_URL;
  else process.env.AGENT_OFFICE_FEDERATION_URL = oldUrl;
  if (oldToken === undefined) delete process.env.AGENT_OFFICE_FEDERATION_TOKEN_FILE;
  else process.env.AGENT_OFFICE_FEDERATION_TOKEN_FILE = oldToken;
  let contender: WebSocket | undefined;
  const inbox: any[] = [];
  const owner = new WebSocket(`ws://127.0.0.1:${office.port}/ws?name=Owner`, {
    origin: `http://127.0.0.1:${office.port}`,
  });
  owner.on('message', (raw) => inbox.push(JSON.parse(raw.toString())));
  const guest = new WebSocket(`ws://127.0.0.1:${office.lanPort}/ws?name=NotOwner`, {
    origin: `http://127.0.0.1:${office.lanPort}`,
  });
  const guests: any[] = [];
  guest.on('message', (raw) => guests.push(JSON.parse(raw.toString())));
  try {
    await until(
      () =>
        inbox.some((m) => m.t === 'welcome') &&
        guests.some((m) => m.t === 'welcome') &&
        traffic.some((m) => m.type === 'federation.peers' && m.peers.length === 1),
    );
    const you = inbox.find((m) => m.t === 'welcome').you;
    const peer = traffic.find((m) => m.type === 'federation.peers' && m.peers.length === 1).peers[0];
    assert.equal(peer.id, you);
    assert.equal(peer.name, 'Owner');
    assert.ok(
      traffic
        .filter((m) => m.type === 'federation.peers')
        .every((m) => !m.peers.some((p: any) => p.id === guests[0].you)),
    );
    const scene = traffic.find((m) => m.type === 'federation.scene').scene;
    assert.ok(scene.floors.some((f: any) => f.info.id.startsWith('herdr-project-')));
    assert.ok(scene.floors.every((f: any) => f.info.dir === ''));
    assert.equal(JSON.stringify(scene).includes('PRIVATE_TERMINAL_TEXT'), false);
    const remote = {
      id: 'room:friend',
      name: 'Friend',
      color: '#ffffff',
      look: peer.look,
      floor: peer.floor,
      x: 3,
      y: 0,
      z: 4,
      rotY: 0,
      moving: false,
      voice: true,
      muted: false,
      sharing: false,
    };
    cloud!.send(JSON.stringify({ type: 'federation.event', epoch, event: { t: 'peer.join', peer: remote } }));
    await until(() => inbox.some((m) => m.t === 'peer.join' && m.peer.id === remote.id));
    owner.send(JSON.stringify({ t: 'move', x: 5, y: 0, z: 7, rotY: 1, moving: true }));
    await until(() =>
      traffic.some(
        (m) => m.type === 'federation.social' && m.from === you && m.message.t === 'move' && m.message.x === 5,
      ),
    );
    cloud!.send(
      JSON.stringify({
        type: 'federation.event',
        epoch,
        event: { t: 'peer.update', peer: { ...peer, x: 0, seat: 'couch-left', drink: 'beer' } },
      }),
    );
    await until(() => inbox.some((m) => m.t === 'peer.update' && m.peer.id === you && m.peer.drink === 'beer'));
    const echoed = inbox.filter((m) => m.t === 'peer.update' && m.peer.id === you).at(-1).peer;
    assert.equal(echoed.x, 5, 'delayed cloud social acknowledgement must not rewind local position');
    owner.send(JSON.stringify({ t: 'rtc', to: remote.id, data: { candidate: null } }));
    await until(() => traffic.some((m) => m.type === 'federation.social' && m.message.t === 'rtc'));
    cloud!.send(
      JSON.stringify({
        type: 'federation.event',
        epoch,
        to: you,
        event: { t: 'rtc', from: remote.id, data: { candidate: null } },
      }),
    );
    await until(() => inbox.some((m) => m.t === 'rtc' && m.from === remote.id));
    let snapshots = 0;
    office.herdr.snapshot = () => ({
      data: String(++snapshots) + 'SANITIZED_REAL_SCREEN\x1b]52;c;U0VDUkVUX0NMSVBCT0FSRA==\x07',
      cols: 80,
      rows: 24,
    });
    await until(() =>
      traffic.some(
        (m) =>
          m.type === 'federation.work' &&
          m.floors.some((f: any) =>
            Object.values(f.screens).some((s: any) => s.snapshot.includes('SANITIZED_REAL_SCREEN')),
          ),
      ),
    );
    const safeWork = traffic.filter((m) => m.type === 'federation.work').at(-1);
    assert.equal(JSON.stringify(safeWork).includes('U0VDUkVUX0NMSVBCT0FSRA=='), false);
    const callCount = office.calls.length;
    cloud!.send(
      JSON.stringify({
        type: 'federation.event',
        epoch,
        to: you,
        event: { t: 'live.input', workerId: 'h-w1-dev', data: 'DO NOT RUN' },
      }),
    );
    await wait(50);
    assert.equal(office.calls.length, callCount);
    const origin = `http://127.0.0.1:${office.port}`;
    assert.equal(
      (
        await fetch(origin + '/api/room/bind', {
          method: 'POST',
          headers: { origin, 'content-type': 'application/json' },
          body: JSON.stringify({ peerId: guests.find((m) => m.t === 'welcome').you }),
        })
      ).status,
      403,
    );
    cloud!.send(
      JSON.stringify({
        type: 'federation.event',
        epoch,
        floorId: peer.floor,
        event: { t: 'ball', ball: { holder: remote.id } },
      }),
    );
    await until(() => inbox.some((m) => m.t === 'ball' && m.ball.holder === remote.id));
    const contenderInbox: any[] = [];
    contender = new WebSocket(`ws://127.0.0.1:${office.port}/ws?name=LocalSecond`, { origin });
    contender.on('message', (raw) => contenderInbox.push(JSON.parse(raw.toString())));
    await until(() => contenderInbox.some((m) => m.t === 'welcome'));
    const contenderId = contenderInbox.find((m) => m.t === 'welcome').you;
    contender.send(JSON.stringify({ t: 'floor.go', floor: peer.floor }));
    contender.send(JSON.stringify({ t: 'ball.take' }));
    await until(() => contenderInbox.some((m) => m.t === 'ball' && m.ball.holder === contenderId));
    await wait(80);
    assert.equal(
      inbox.some((m) => m.t === 'ball' && m.ball.holder === contenderId),
      false,
      'local toy simulator must not overwrite cloud authority',
    );
    cloud!.terminate();
    await until(() => inbox.some((m) => m.t === 'peer.leave' && m.id === remote.id));
    assert.equal(owner.readyState, WebSocket.OPEN);
    const disconnected = (await fetch(origin + '/api/room/session').then((r) => r.json())) as any;
    assert.equal(disconnected.bridge, true);
    assert.equal(disconnected.publisherOnline, false);
    contender.close();
    await until(() => inbox.some((m) => m.t === 'ball' && !m.ball.holder));
  } finally {
    contender?.terminate();
    owner.terminate();
    guest.terminate();
    await office.cleanup();
    for (const s of wss.clients) s.terminate();
    wss.close();
    await new Promise<void>((r) => server.close(() => r()));
    rmSync(dir, { recursive: true, force: true });
  }
});

test('an office without federation tells its owner there is no room, and still refuses everyone else', async () => {
  const oldUrl = process.env.AGENT_OFFICE_FEDERATION_URL;
  delete process.env.AGENT_OFFICE_FEDERATION_URL;
  const office = await lanOffice();
  if (oldUrl !== undefined) process.env.AGENT_OFFICE_FEDERATION_URL = oldUrl;
  try {
    // The page asks this every 15 seconds; a refusal here is an error in the owner's console.
    const own = await fetch(`http://127.0.0.1:${office.port}/api/room/session`);
    assert.equal(own.status, 200);
    const body = (await own.json()) as any;
    assert.equal(body.member, null);
    assert.equal(body.bridge, undefined);
    const site = await fetch(`http://127.0.0.1:${office.port}/api/room/session`, { headers: { origin: 'https://evil.example' } });
    assert.equal(site.status, 403);
    const lan = await fetch(`http://127.0.0.1:${office.lanPort}/api/room/session`);
    assert.notEqual(lan.status, 200);
    const members = await fetch(`http://127.0.0.1:${office.port}/api/room/members`);
    assert.equal(members.status, 403);
  } finally {
    await office.cleanup();
  }
});
