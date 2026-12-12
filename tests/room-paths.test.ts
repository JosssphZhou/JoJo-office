import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startRoomServer } from '../src/server/room/server.js';
const raw = (port: number, target: string, upgrade = false) =>
  new Promise<string>((resolve, reject) => {
    const socket = net.connect(port, '127.0.0.1');
    let response = '';
    socket.setTimeout(1200, () => socket.destroy(Error('Response timeout')));
    socket.on('connect', () =>
      socket.write(
        `GET ${target} HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\n${upgrade ? 'Connection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: ' + randomBytes(16).toString('base64') + '\r\n' : 'Connection: close\r\n'}\r\n`,
      ),
    );
    socket.on('data', (d) => {
      response += d.toString();
      if (response.includes('\r\n\r\n')) socket.end();
    });
    socket.on('end', () => resolve(response));
    socket.on('error', reject);
  });
for (const upgrade of [false, true])
  test(`malformed raw ${upgrade ? 'upgrade' : 'HTTP'} paths receive 400 and the room stays alive`, async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'room-path-'));
    writeFileSync(path.join(dir, 'index.html'), '<head></head>');
    const app = await startRoomServer({ stateDir: dir, publicDir: dir, port: 0, secureCookies: false });
    try {
      assert.match(await raw(app.port, '//[', upgrade), /^HTTP\/1.1 400/);
      assert.match(await raw(app.port, '/%E0%A4%A', upgrade), /^HTTP\/1.1 400/);
      assert.equal((await fetch(`http://127.0.0.1:${app.port}/api/health`)).status, 200);
    } finally {
      app.shutdown();
      rmSync(dir, { recursive: true, force: true });
    }
  });
test('encoded resource paths pass the room gate before the visitor fallback', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'room-path-'));
  writeFileSync(path.join(dir, 'index.html'), '<head></head>');
  const app = await startRoomServer({ stateDir: dir, publicDir: dir, port: 0, secureCookies: false });
  try {
    assert.match(await raw(app.port, '/%6deetings/room'), /^HTTP\/1.1 403/);
    assert.match(await raw(app.port, '/%69ndex.html'), /^HTTP\/1.1 302/);
    assert.match(await raw(app.port, '/assets/..%2findex.html'), /^HTTP\/1.1 400/);
  } finally {
    app.shutdown();
    rmSync(dir, { recursive: true, force: true });
  }
});
