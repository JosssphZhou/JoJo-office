import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { loadConfig } from '../src/server/config.js';
import { startServer } from '../src/server/server.js';
import { MARK_END, MARK_GPU, MARK_UNITS, parseProbe } from '../src/server/serverroom/parse.js';
import { createServerRoom } from '../src/server/serverroom/index.js';
import { sshLook } from '../src/server/serverroom/probe.js';
import { OFFLINE_ROOM, ROOM_STALE_MS, gpuLevel, roomLights } from '../src/shared/serverroom.js';

// What the Windows box really printed over ssh on 2026-10-02: WSL's banner (in UTF-16, so every other byte
// is a NUL) and an "Accepted publickey" line come before the script's own lines.
const BANNER = 'w\0s\0l\0:\0 \0请\0\r\0\nAccepted publickey for zhuanz from UNKNOWN port 65535 ssh2: ED25519 SHA256:abc\n';
const ok = (gpu: string, units: string) => `${BANNER}${MARK_GPU}\n${gpu}\n${MARK_UNITS}\n${units}\n${MARK_END}\n`;
const NOW = 1_000_000;

test('a real answer from the box: the card and both services, read past the banner', () => {
  const s = parseProbe(ok('98, 11215, 12227', 'active\nactive'), NOW);
  assert.equal(s.online, true);
  assert.deepEqual(s.gpu, { util: 98, memUsed: 11215, memTotal: 12227 });
  assert.deepEqual(s.services, { tts: 'active', asr: 'active' });
  const lights = roomLights(s, NOW);
  assert.equal(lights.gpu, 'heavy');
  assert.equal(lights.utilSegments, 8);
  assert.equal(lights.memSegments, 7);
  assert.equal(lights.tts, 'up');
  assert.equal(lights.gpuText, '98%  11.0 / 11.9 GB');
});

test('the lights follow the card: idle, busy and heavy, and the meters fill in segments', () => {
  assert.deepEqual([0, 9, 10, 59, 60, 100].map((util) => gpuLevel({ util, memUsed: 0, memTotal: 100 })), ['idle', 'idle', 'busy', 'busy', 'heavy', 'heavy']);
  assert.equal(gpuLevel(null), 'off');
  const at = (util: number, memUsed: number) => roomLights(parseProbe(ok(`${util}, ${memUsed}, 12000`, 'active\nactive'), NOW), NOW);
  assert.equal(at(0, 0).utilSegments, 0);
  assert.equal(at(1, 100).utilSegments, 1, 'a card doing anything lights the first segment');
  assert.equal(at(50, 6000).utilSegments, 4);
  assert.equal(at(50, 6000).memSegments, 4);
  assert.equal(at(100, 12000).memSegments, 8);
});

test('a service that is not running is a red lamp, and the other lamp is not affected', () => {
  for (const down of ['inactive', 'failed', 'deactivating']) {
    const l = roomLights(parseProbe(ok('5, 100, 12000', `${down}\nactive`), NOW), NOW);
    assert.equal(l.tts, 'down', down);
    assert.equal(l.asr, 'up');
    assert.equal(l.online, true);
  }
  const l = roomLights(parseProbe(ok('5, 100, 12000', 'active\nfailed'), NOW), NOW);
  assert.deepEqual([l.tts, l.asr], ['up', 'down']);
});

test('a card the box cannot read (no nvidia-smi) leaves the room online with the services still shown', () => {
  const s = parseProbe(ok('', 'active\ninactive'), NOW);
  assert.equal(s.online, true);
  assert.equal(s.gpu, null);
  const l = roomLights(s, NOW);
  assert.equal(l.gpu, 'off');
  assert.equal(l.gpuText, '显卡无读数');
  assert.deepEqual([l.tts, l.asr], ['up', 'down']);
});

test('output that stops before the end marker is offline, whatever else it printed', () => {
  const s = parseProbe(`${BANNER}${MARK_GPU}\n98, 11215, 12227\n${MARK_UNITS}\nactive\n`, NOW);
  assert.equal(s.online, false);
  assert.equal(s.gpu, null);
  assert.equal(parseProbe('', NOW).online, false);
  assert.equal(parseProbe(BANNER, NOW).online, false);
});

test('a look that is too old counts as no look: the room shows offline with every lamp unknown', () => {
  const s = parseProbe(ok('98, 11215, 12227', 'active\nactive'), NOW);
  const old = roomLights(s, NOW + ROOM_STALE_MS + 1);
  assert.equal(old.online, false);
  assert.equal(old.gpu, 'off');
  assert.equal(old.utilSegments, 0);
  assert.deepEqual([old.tts, old.asr], ['unknown', 'unknown']);
  assert.equal(old.gpuText, '离线');
  assert.equal(roomLights(OFFLINE_ROOM, NOW).online, false);
});

test('a failed ssh makes the room offline and does not throw; a good one brings it back', async () => {
  let answer: () => Promise<string> = () => Promise.reject(new Error('ssh: connect to host room-box port 22: Operation timed out'));
  let clock = 5_000;
  const room = createServerRoom({ run: () => answer(), now: () => clock, every: 1_000_000 });
  room.state(); // the first ask starts the first look
  await room.look();
  assert.deepEqual(room.state(), { online: false, at: 5_000, gpu: null, services: { tts: 'unknown', asr: 'unknown' } });
  await room.look(); // the state() above started another, still failing: let it end
  clock = 6_000;
  answer = async () => ok('3, 500, 12000', 'active\nactive');
  await room.look();
  assert.equal(room.state().online, true);
  assert.equal(room.state().at, 6_000);
  room.stop();
});

test('looks never overlap, and asking for the state does not wait for one', async () => {
  let calls = 0;
  let release!: (s: string) => void;
  const room = createServerRoom({ run: () => (calls++, new Promise<string>((r) => (release = r))), every: 1_000_000 });
  const first = room.look();
  const second = room.look();
  assert.equal(calls, 1);
  const before = Date.now();
  assert.equal(room.state().online, false);
  assert.ok(Date.now() - before < 50, 'state() answers at once while a look is still out');
  release(ok('1, 1, 2', 'active\nactive'));
  await Promise.all([first, second]);
  assert.equal(room.state().online, true);
  room.stop();
});

test('the real ssh, pointed at a host that is not there, ends offline', async (t) => {
  const prior = process.env.AGENT_OFFICE_ROOM_HOST;
  process.env.AGENT_OFFICE_ROOM_HOST = 'no-such-host.invalid';
  t.after(() => (prior === undefined ? delete process.env.AGENT_OFFICE_ROOM_HOST : (process.env.AGENT_OFFICE_ROOM_HOST = prior)));
  const room = createServerRoom({ run: sshLook, every: 1_000_000 });
  await room.look();
  assert.equal(room.state().online, false);
  assert.ok(room.state().at > 0, 'a failed look is still a look');
  room.stop();
});

test('GET /serverroom/status answers on the real server, offline when the box cannot be reached', async (t) => {
  const prior = process.env.AGENT_OFFICE_ROOM_HOST;
  process.env.AGENT_OFFICE_ROOM_HOST = 'no-such-host.invalid';
  t.after(() => (prior === undefined ? delete process.env.AGENT_OFFICE_ROOM_HOST : (process.env.AGENT_OFFICE_ROOM_HOST = prior)));
  const home = mkdtempSync(path.join(os.tmpdir(), 'office-serverroom-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const port = await new Promise<number>((resolve) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const p = (s.address() as net.AddressInfo).port;
      s.close(() => resolve(p));
    });
  });
  const cfg = loadConfig(['--home', home, '--password', 'fixture', '--port', String(port)]);
  cfg.source = 'herdr';
  const office = await startServer(cfg, { herdr: { pollMs: 100_000, eventsFile: path.join(home, 'events.jsonl'), run: async () => '' } });
  t.after(() => office.shutdown());
  const res = await fetch(`http://127.0.0.1:${port}/serverroom/status`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type') ?? '', /json/);
  const body = (await res.json()) as { online: boolean; services: Record<string, string> };
  assert.equal(body.online, false);
  assert.deepEqual(body.services, { tts: 'unknown', asr: 'unknown' });
});
