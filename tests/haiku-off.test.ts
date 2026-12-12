import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chatWithBuli } from '../src/server/buli-chat/index.js';
import { claudeNamer } from '../src/server/herdr/naming.js';
import { TaskNamer } from '../src/server/tasks.js';

test('with the small model off, Buli, herdr names and worker labels never start claude, and Buli still answers', async (t) => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'haiku-off-'));
  const marker = path.join(home, 'started');
  const fake = path.join(home, 'claude');
  writeFileSync(fake, `#!/bin/sh\nprintf started >> '${marker}'\nexit 7\n`);
  chmodSync(fake, 0o700);
  const saved = { buli: process.env.AGENT_OFFICE_BULI_CLAUDE, bin: process.env.AGENT_OFFICE_CLAUDE_BIN, haiku: process.env.AGENT_OFFICE_HAIKU };
  process.env.AGENT_OFFICE_BULI_CLAUDE = fake;
  process.env.AGENT_OFFICE_CLAUDE_BIN = fake;
  delete process.env.AGENT_OFFICE_HAIKU;
  t.after(() => {
    for (const [k, v] of [['AGENT_OFFICE_BULI_CLAUDE', saved.buli], ['AGENT_OFFICE_CLAUDE_BIN', saved.bin], ['AGENT_OFFICE_HAIKU', saved.haiku]] as const) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
    rmSync(home, { recursive: true, force: true });
  });

  const reply = await chatWithBuli({ text: '不理过来' });
  assert.equal(reply.asleep, false);
  assert.ok(reply.reply.length > 0 && reply.reply.length <= 4, reply.reply);

  assert.equal(await claudeNamer()({ title: '排查录音', name: 'a', workspace: 'w', cwd: '/tmp', tail: '' } as Parameters<ReturnType<typeof claudeNamer>>[0]), null);

  const labels = new TaskNamer(fake, {}, () => '', () => {});
  labels.request('w1', { prompts: ['fix the recorder'], tools: [], epoch: 0 });
  await new Promise(resolve => setTimeout(resolve, 1500));

  assert.equal(existsSync(marker), false, 'claude was started');
});
