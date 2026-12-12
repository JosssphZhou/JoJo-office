import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { readDispatches, statusOf } from '../src/server/herdr.js';

test('herdr statuses map onto the office worker statuses', () => {
  assert.equal(statusOf('working'), 'working');
  assert.equal(statusOf('blocked'), 'needs_input');
  assert.equal(statusOf('done'), 'done');
  assert.equal(statusOf('idle'), 'idle');
  assert.equal(statusOf(undefined), 'idle');
});

test('dispatch lines are read from the end of the log, with the model they name', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'herdr-'));
  const file = path.join(dir, 'events.jsonl');
  writeFileSync(
    file,
    [
      JSON.stringify({ type: 'decision', id: 'x' }),
      JSON.stringify({ type: 'dispatch', id: 'a', target: 'code-review', task: '审查', actual: { executor: 'codex-cli', model: 'gpt-6.1-sol' } }),
      '{"type":"dispatch", broken',
      JSON.stringify({ type: 'dispatch', id: 'b', target: 'doc-stats', model: 'gpt-6-luna' }),
    ].join('\n'),
  );
  const got = readDispatches(file);
  assert.deepEqual(
    got.map((d) => [d.id, d.target, d.model, d.executor]),
    [
      ['a', 'code-review', 'gpt-6.1-sol', 'codex-cli'],
      ['b', 'doc-stats', 'gpt-6-luna', ''],
    ],
  );
  assert.deepEqual(readDispatches(path.join(dir, 'missing.jsonl')), []);
});
