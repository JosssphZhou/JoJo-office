import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import { startPublisher } from '../src/server/publisher/index.js';

const delay = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
async function until(predicate: () => boolean, timeout = 7000): Promise<void> {
  const deadline = Date.now() + timeout;
  while (!predicate()) { if (Date.now() > deadline) throw new Error('Expected publisher frame not received'); await delay(25); }
}

test('real WebSocket bridge sends only sanitized work, ignores cloud commands, and clears a lost source', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'publisher-bridge-'));
  const tokenFile = path.join(dir, 'token'); writeFileSync(tokenFile, 'test-token-'.repeat(5), { mode: 0o600 });
  const local = http.createServer(), cloud = http.createServer();
  const source = new WebSocketServer({ server: local }), remote = new WebSocketServer({ server: cloud });
  await Promise.all([new Promise<void>(r => local.listen(0, '127.0.0.1', r)), new Promise<void>(r => cloud.listen(0, '127.0.0.1', r))]);
  const sourcePort = (local.address() as { port: number }).port, cloudPort = (cloud.address() as { port: number }).port;
  const sourceMessages: Record<string, unknown>[] = [], packets: any[] = [];
  let localSocket: WebSocket | undefined;
  let localConnections = 0;
  let remoteSocket: WebSocket | undefined;
  source.on('connection', socket => {
    localSocket = socket; localConnections++;
    socket.send(JSON.stringify({ t: 'welcome', floor: 'local', floors: [{ id: 'local' }], workers: [{ id: 'pane-local', name: 'Worker', deskId: 'a', kind: 'agent', status: 'working', env: { TOKEN: 'never-share' }, worktree: { path: '/private/never-share' } }], projectsDir: '/private/never-share' }));
    socket.on('message', raw => {
      const msg = JSON.parse(raw.toString()); sourceMessages.push(msg);
      if (msg.t === 'worker.attach') socket.send(JSON.stringify({ t: 'term.snapshot', workerId: 'pane-local', data: 'REAL SCREEN\x1b]52;c;bmV2ZXItc2hhcmU=\x07', cols: 80, rows: 24 }));
    });
  });
  remote.on('connection', (socket, req) => {
    remoteSocket = socket;
    assert.equal(req.headers.authorization, 'Bearer ' + 'test-token-'.repeat(5));
    socket.send(JSON.stringify({ t: 'live.input', workerId: 'pane-local', data: 'touch /tmp/should-not-run' }));
    socket.on('message', raw => packets.push(JSON.parse(raw.toString())));
  });
  const publisher = startPublisher({ source: `ws://127.0.0.1:${sourcePort}/ws`, destination: `ws://127.0.0.1:${cloudPort}/room/publisher`, tokenFile });
  try {
    await until(() => packets.some(p => p.type === 'publisher.snapshot' && Object.keys(p.screens).length));
    const snapshot = packets.find(p => p.type === 'publisher.snapshot' && Object.keys(p.screens).length);
    assert.equal(snapshot.workers.length, 1);
    assert.match(snapshot.workers[0].id, /^[a-f0-9]{24}$/);
    assert.match((Object.values(snapshot.screens)[0] as { snapshot: string }).snapshot, /REAL SCREEN/);
    assert.equal(JSON.stringify(snapshot).includes('never-share'), false);
    assert.equal(JSON.stringify(snapshot).includes('bmV2ZXItc2hhcmU='), false);
    assert.deepEqual([...new Set(sourceMessages.map(m => m.t))].sort(), ['live.watch', 'worker.attach']);
    const oldCount = packets.length;
    localSocket?.terminate();
    await until(() => packets.slice(oldCount).some(p => p.type === 'publisher.offline'));
    assert.equal(sourceMessages.some(m => m.t === 'live.input'), false);
    await until(() => localConnections >= 2 && packets.slice(oldCount).some(p => p.type === 'publisher.snapshot' && Object.keys(p.screens).length));
    assert.ok(localConnections >= 2, 'lost source reconnected and supplied a fresh screen');
    remoteSocket?.terminate();
    await until(() => source.clients.size === 0, 700);
    assert.equal(source.clients.size, 0, 'cloud disconnect immediately releases local watches');
  } finally {
    publisher.stop();
    for (const ws of source.clients) ws.terminate(); for (const ws of remote.clients) ws.terminate();
    source.close(); remote.close();
    await Promise.all([new Promise<void>(r => local.close(() => r())), new Promise<void>(r => cloud.close(() => r()))]);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('standalone publisher stays alive while its cloud is unavailable', async () => {
  const { spawn } = await import('node:child_process');
  const dir = mkdtempSync(path.join(tmpdir(), 'publisher-retry-'));
  const tokenFile = path.join(dir, 'token');
  writeFileSync(tokenFile, 'test-token-'.repeat(5), { mode: 0o600 });
  const unused = http.createServer();
  await new Promise<void>(r => unused.listen(0, '127.0.0.1', r));
  const port = (unused.address() as { port: number }).port;
  await new Promise<void>(r => unused.close(() => r()));
  const child = spawn(process.execPath, ['--import', 'tsx', '--input-type=module', '-e',
    "import { publisherCommand } from './src/server/publisher/main.ts'; publisherCommand(process.argv.slice(1));",
    '--', '--url', `ws://127.0.0.1:${port}/room/publisher`, '--token-file', tokenFile], { cwd: process.cwd(), stdio: ['ignore', 'pipe', 'pipe'] });
  let logs = '';
  child.stdout.on('data', b => { logs += b; });
  try {
    await until(() => logs.includes('reconnecting') || child.exitCode !== null);
    await delay(1250);
    assert.equal(child.exitCode, null, 'retry must keep the standalone process alive');
    assert.ok(logs.split('office publisher: connecting').length >= 3, 'a second connection was attempted');
  } finally {
    if (child.exitCode === null) {
      child.kill('SIGTERM');
      await new Promise<void>(r => child.once('exit', () => r()));
    }
    rmSync(dir, { recursive: true, force: true });
  }
});
