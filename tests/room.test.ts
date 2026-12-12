import { roomScene } from './room-fixture.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { RoomStore } from '../src/server/room/store.js';
test('invites are single use, roles persist, grants disappear after restart', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'room-test-'));
  try {
    const s = new RoomStore(dir);
    const owner = s.join(readFileSync(path.join(dir, 'owner-token'), 'utf8').trim(), 'Owner');
    assert.equal(owner.member.role, 'owner');
    const invite = s.invite('friend');
    const friend = s.join(invite.token, 'Friend');
    assert.throws(() => s.join(invite.token, 'Imposter'));
    assert.equal(s.canRead(friend.member.id), false);
    s.grant(friend.member.id, true);
    assert.equal(s.canRead(friend.member.id), true);
    const restarted = new RoomStore(dir);
    assert.equal(restarted.session(friend.token)?.role, 'friend');
    assert.equal(restarted.canRead(friend.member.id), false);
    const co = s.join(s.invite('cofounder').token, 'Co');
    assert.equal(s.canRead(co.member.id), true);
    s.remove(friend.member.id);
    assert.equal(s.session(friend.token), undefined);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

import { writeFileSync } from 'node:fs';
import { WebSocket } from 'ws';
import { ensureStopped } from '../src/server/room/lock.js';
import { startRoomServer } from '../src/server/room/server.js';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Waits until `f` holds or two seconds pass, for what arrives later under a busy machine. */
const until = async (f: () => boolean) => {
  for (const end = Date.now() + 2000; !f() && Date.now() < end; ) await wait(20);
};
test('live room authenticates every boundary, grants read only, and restores the same permanent member', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'room-live-'));
  writeFileSync(path.join(dir, 'index.html'), '<html><head></head></html>');
  writeFileSync(path.join(dir, 'room.html'), '<html><head></head></html>');
  const app = await startRoomServer({
    stateDir: dir,
    publicDir: dir,
    port: 0,
    secureCookies: false,
  });
  const origin = `http://127.0.0.1:${app.port}`,
    sockets: WebSocket[] = [];
  const request = async (route: string, data?: unknown, cookie?: string, method = 'POST', cross = false) =>
    fetch(origin + route, {
      method: data === undefined ? 'GET' : method,
      headers: {
        ...(cookie ? { cookie } : {}),
        origin: cross ? 'https://evil.invalid' : origin,
        'content-type': 'application/json',
      },
      ...(data === undefined ? {} : { body: JSON.stringify(data) }),
    });
  const join = async (token: string, name: string) => {
    const r = await request('/api/room/join', { token, name });
    assert.equal(r.status, 200);
    return {
      cookie: r.headers.get('set-cookie')!.split(';')[0],
      session: (await r.json()) as any,
    };
  };
  const connect = async (cookie?: string, publisher = false) => {
    const ws = new WebSocket(origin.replace('http', 'ws') + (publisher ? '/room/federation' : '/ws'), {
      headers: {
        origin,
        ...(cookie ? { cookie } : {}),
        ...(publisher ? { authorization: `Bearer ${app.store.publisherToken}` } : {}),
      },
    });
    sockets.push(ws);
    const messages: any[] = [];
    ws.on('message', (d) => messages.push(JSON.parse(d.toString())));
    await new Promise<void>((resolve, reject) => {
      ws.once('open', resolve);
      ws.once('error', reject);
    });
    await wait(25);
    return { ws, messages };
  };
  try {
    assert.equal((await fetch(origin + '/', { redirect: 'manual' })).status, 302);
    await assert.rejects(connect(), /401/);
    const owner = await join(readFileSync(path.join(dir, 'owner-token'), 'utf8').trim(), 'Owner');
    const issue = async (role: string) =>
      ((await (await request('/api/room/invites', { role }, owner.cookie)).json()) as any).token;
    const friend = await join(await issue('friend'), 'Friend'),
      co = await join(await issue('cofounder'), 'Co');
    assert.equal((await request('/api/room/invites', { role: 'owner' }, friend.cookie)).status, 403);
    assert.equal(
      (await request('/api/room/grants', { memberId: friend.session.member.id, allow: true }, friend.cookie)).status,
      403,
    );
    assert.equal(
      (
        await request(
          '/api/room/grants',
          { memberId: friend.session.member.id, allow: true },
          owner.cookie,
          'POST',
          true,
        )
      ).status,
      403,
    );
    const pub = await connect(undefined, true);
    const frame = {
      type: 'federation.work',
      epoch: 'test-epoch',
      seq: 1,
      floors: [
        {
          floorId: 'herdr-all',
          workers: [
            {
              id: 'worker-one',
              deskId: 'original-desk-7',
              name: 'Private worker',
              topic: 'private-task-secret',
              status: 'working',
            },
          ],
          screens: {
            'worker-one': { snapshot: 'terminal-secret', cols: 80, rows: 24 },
          },
        },
      ],
    };
    pub.ws.send(JSON.stringify({ type: 'federation.hello', version: 1, epoch: 'test-epoch' }));
    pub.ws.send(JSON.stringify({ type: 'federation.scene', epoch: 'test-epoch', revision: 1, scene: roomScene() }));
    pub.ws.send(JSON.stringify(frame));
    await wait(50);
    const identity = (await (await request('/api/whoami', undefined, friend.cookie)).json()) as any;
    assert.equal(identity.me.account.name, 'Friend');
    const outsider = await connect(friend.cookie),
      reader = await connect(co.cookie);
    assert.equal(JSON.stringify(outsider.messages).includes('private-task-secret'), false);
    assert.equal(reader.messages.find((m) => m.t === 'welcome').workers[0].topic, 'private-task-secret');
    outsider.ws.send(JSON.stringify({ t: 'live.open', workerId: 'worker-one' }));
    reader.ws.send(JSON.stringify({ t: 'live.open', workerId: 'worker-one' }));
    await wait(50);
    assert.equal(JSON.stringify(outsider.messages).includes('terminal-secret'), false);
    assert.equal(
      reader.messages.some((m) => m.t === 'live.frame' && m.data === 'terminal-secret'),
      true,
    );
    assert.equal((await request('/api/room/request', {}, friend.cookie)).status, 200);
    assert.equal(
      (await request('/api/room/grants', { memberId: friend.session.member.id, allow: true }, owner.cookie)).status,
      200,
    );
    await wait(30);
    const granted = await connect(friend.cookie);
    granted.ws.send(JSON.stringify({ t: 'live.open', workerId: 'worker-one' }));
    await wait(30);
    assert.equal(
      granted.messages.some((m) => m.t === 'live.frame'),
      true,
    );
    granted.ws.send(
      JSON.stringify({
        t: 'live.input',
        workerId: 'worker-one',
        data: 'touch /tmp/no',
      }),
    );
    await wait(20);
    assert.equal(JSON.stringify(pub.messages).includes('touch /tmp/no'), false);
    await request('/api/room/grants', { memberId: friend.session.member.id, allow: false }, owner.cookie);
    await wait(30);
    assert.equal(granted.ws.readyState, WebSocket.CLOSED);
    const denied = await connect(friend.cookie);
    assert.equal(denied.messages.find((m) => m.t === 'welcome').workers.length, 0);
    await request('/api/room/logout', {}, friend.cookie);
    assert.equal(((await (await request('/api/room/session', undefined, friend.cookie)).json()) as any).member, null);
    const recovery = (await (
      await request('/api/room/invites', { memberId: friend.session.member.id }, owner.cookie)
    ).json()) as any;
    const recovered = await join(recovery.token, 'Ignored rename');
    assert.equal(recovered.session.member.id, friend.session.member.id);
    assert.equal(recovered.session.member.name, 'Friend');
    pub.ws.send(JSON.stringify({ ...frame, seq: 2, floors: frame.floors.map((f) => ({ ...f, screens: {} })) }));
    await until(() => reader.messages.some((m) => m.t === 'live.closed'));
    assert.equal(
      reader.messages.some((m) => m.t === 'live.closed'),
      true,
    );
    pub.ws.close();
    await wait(40);
    assert.equal(
      ((await (await request('/api/room/session', undefined, co.cookie)).json()) as any).publisherOnline,
      false,
    );
  } finally {
    for (const ws of sockets) ws.terminate();
    app.shutdown();
    await wait(30);
    rmSync(dir, { recursive: true, force: true });
  }
});
