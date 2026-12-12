import { signedCookie } from './support/visitor-auth.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import WebSocket from 'ws';
import { loadConfig } from '../src/server/config.js';
import { startServer } from '../src/server/server.js';
import { imageExt, pasteFileCommand, saveImage } from '../src/server/live-terminal/images.js';

const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 7)]);
const freePort = () => new Promise<number>(resolve => {
  const s = net.createServer();
  s.listen(0, '127.0.0.1', () => { const port = (s.address() as net.AddressInfo).port; s.close(() => resolve(port)); });
});

test('only what really is a PNG, JPEG, GIF or WebP counts as an image, whatever its type says', () => {
  assert.equal(imageExt('image/png', png), 'png');
  assert.equal(imageExt('image/jpeg', png), undefined, 'bytes of another type');
  assert.equal(imageExt('image/svg+xml', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), undefined);
  assert.equal(imageExt('image/png', Buffer.from('#!/bin/sh\nrm -rf ~\n')), undefined);
  assert.equal(imageExt(undefined, png), undefined);
  assert.equal(imageExt('image/webp', Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(8)])), 'webp');
  assert.equal(imageExt('image/gif', Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(12)])), 'gif');
});

test('a saved image is private to this user, and old ones go', t => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'office-img-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const old = saveImage(dir, 'png', png);
  assert.equal(statSync(old).mode & 0o777, 0o600);
  assert.equal(statSync(dir).mode & 0o777, 0o700);
  utimesSync(old, new Date(Date.now() - 25 * 3600 * 1000), new Date(Date.now() - 25 * 3600 * 1000));
  const fresh = saveImage(dir, 'png', png);
  assert.ok(!existsSync(old) && existsSync(fresh));
});

test('the path is pasted escaped for a shell, between the paste markers that make an agent take it as an image', () => {
  assert.deepEqual(pasteFileCommand('w1:p1', '/Users/a b/(x)/p.png'), ['pane', 'send-text', 'w1:p1', '\x1b[200~/Users/a\\ b/\\(x\\)/p.png\x1b[201~']);
});

test('an image pasted on the open terminal is saved and its path pasted into that pane, and only that one', async t => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'office-live-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const cfg = loadConfig(['--home', home, '--password', 'fixture', '--port', String(await freePort())]);
  cfg.source = 'herdr';
  const acts: string[][] = [];
  const office = await startServer(cfg, { publicDir: home, herdr: {
    pollMs: 100_000, namer: null, eventsFile: path.join(home, 'events.jsonl'),
    run: async args => args[0] === 'agent'
      ? JSON.stringify({ result: { agents: [{ name: 'test', pane_id: 'w1:p1', workspace_id: 'w1', agent: 'claude', agent_status: 'working' }] } })
      : args[0] === 'workspace' ? JSON.stringify({ result: { workspaces: [{ workspace_id: 'w1', label: 'Test' }] } }) : '',
    act: async args => { acts.push(args); return { ok: true, out: '' }; },
    observe: (_pane, onFrame) => { queueMicrotask(() => onFrame({ data: 'X', cols: 80, rows: 24, full: true })); return () => {}; },
  } });
  t.after(() => office.shutdown());
  const base = `http://127.0.0.1:${cfg.port}`;
  const connect = async () => {
    const ws = new WebSocket(base.replace('http', 'ws') + '/ws', { origin: base, headers: { cookie: await signedCookie(base, office) } });
    t.after(() => ws.terminate());
    const inbox: any[] = [];
    ws.on('message', raw => inbox.push(JSON.parse(raw.toString())));
    await new Promise<void>((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject); });
    return { inbox, send: (msg: object) => ws.send(JSON.stringify(msg)) };
  };
  const until = async (fn: () => boolean) => {
    const end = Date.now() + 1500;
    while (!fn() && Date.now() < end) await new Promise(r => setTimeout(r, 10));
    assert.ok(fn(), 'expected a response');
  };
  const a = await connect(), b = await connect();
  await until(() => a.inbox.some(m => m.t === 'welcome') && b.inbox.some(m => m.t === 'welcome'));
  const piece = (seq: number, last: boolean, data: Buffer, mime = 'image/png') => ({ t: 'live.image', workerId: 'h-test', seq, last, mime, data: data.toString('base64') });
  a.send(piece(0, true, png));
  await new Promise(r => setTimeout(r, 100));
  assert.equal(acts.length, 0, 'nothing is pasted before the terminal is open');
  a.send({ t: 'live.open', workerId: 'h-test' });
  await until(() => a.inbox.some(m => m.t === 'live.frame'));
  b.send(piece(0, true, png));
  await new Promise(r => setTimeout(r, 100));
  assert.equal(acts.length, 0, 'a connection that has not opened it cannot paste');
  a.send(piece(0, false, png.subarray(0, 20)));
  a.send(piece(1, true, png.subarray(20)));
  await until(() => a.inbox.some(m => m.t === 'live.imaged' && m.ok));
  assert.equal(acts.length, 1);
  assert.equal(acts[0][1], 'send-text'); assert.equal(acts[0][2], 'w1:p1');
  const pasted = acts[0][3].replace(/^\x1b\[200~/, '').replace(/\x1b\[201~$/, '').replace(/\\(.)/g, '$1');
  assert.ok(acts[0][3].startsWith('\x1b[200~') && acts[0][3].endsWith('\x1b[201~'));
  assert.equal(path.dirname(pasted), path.join(cfg.dataDir, 'herdr', 'pasted-images'));
  assert.deepEqual(readFileSync(pasted), png, 'the two pieces were put back together');
  a.send(piece(0, true, Buffer.from('#!/bin/sh\necho not an image, claimed to be one\n'), 'image/png'));
  await until(() => a.inbox.some(m => m.t === 'live.imaged' && m.reason === 'type'));
  for (let seq = 0; seq < 17; seq++) a.send(piece(seq, false, Buffer.alloc(512 * 1024)));
  await until(() => a.inbox.some(m => m.t === 'live.imaged' && m.reason === 'size'));
  a.send(piece(3, true, png));
  await until(() => a.inbox.filter(m => m.t === 'live.imaged' && m.reason === 'failed').length === 1);
  assert.equal(acts.length, 1, 'nothing else was pasted');
  a.send({ t: 'live.close' });
  a.send(piece(0, true, png));
  await new Promise(r => setTimeout(r, 100));
  assert.equal(acts.length, 1, 'closing the terminal ends the right to paste');
});
