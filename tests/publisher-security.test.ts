import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, chmodSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { validateEndpoints, readPublisherToken, publicWorker } from '../src/server/publisher/security.js';

test('publisher cannot take cloud commands or credentials to remote source endpoints', () => {
  for (const source of ['ws://example.org/ws', 'ws://127.0.0.1.evil/ws', 'ws://user:pass@127.0.0.1/ws', 'ws://127.0.0.1/ws?token=secret']) {
    assert.throws(() => validateEndpoints(source, 'wss://room.example/room/publisher'));
  }
  for (const cloud of ['ws://example.org/room/publisher', 'wss://user:pass@example.org/room/publisher', 'wss://room.example/wrong']) {
    assert.throws(() => validateEndpoints('ws://127.0.0.1:4610/ws', cloud));
  }
  assert.doesNotThrow(() => validateEndpoints('ws://127.0.0.1:4610/ws', 'wss://room.example/room/publisher'));
});

test('publisher requires private credential file and strips filesystem and session metadata', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'publisher-token-'));
  try {
    const file = path.join(dir, 'token');
    writeFileSync(file, 'a'.repeat(48), { mode: 0o600 });
    assert.equal(readPublisherToken(file), 'a'.repeat(48));
    chmodSync(file, 0o644);
    assert.throws(() => readPublisherToken(file));
    const worker = publicWorker({ id: '/private/pane', provider: 'codex', nameSource: 'pane', name: '真实员工', status: 'working', kind: 'agent', deskId: 'desk-1', color: '#abcdef', cols: 80, rows: 24, worktree: { path: '/private/project' }, sessionId: 'secret', env: { SECRET: 'secret' }, staff: { files: ['/private/task'] }, activity: 'working', task: { name: 'task', summary: 'summary' } });
    assert.ok(worker);
    assert.match(worker.id, /^[a-f0-9]{24}$/);
    assert.equal(worker.name, '真实员工');
    assert.equal(worker.activity, 'working');
    assert.equal(worker.provider, 'codex');
    assert.equal(worker.nameSource, 'pane');
    assert.equal(JSON.stringify(worker).includes('/private'), false);
    assert.equal(JSON.stringify(worker).includes('secret'), false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
