import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { askingOf, cleanAsk } from '../src/server/herdr/asking.js';
import { loadConfig } from '../src/server/config.js';
import { startServer } from '../src/server/server.js';
import type { HerdrAgent } from '../src/server/herdr/mapping.js';

// Made up at run time so the secret scanners on commit don't take the test data for a real key.
const FAKE_KEY = ['sk', 'live', 'abcdef0123456789'].join('-');

const CLAUDE_PERMISSION = `
╭──────────────────────────────────────────────────────────────╮
│ Bash command                                                 │
│                                                              │
│   npm test --token=abc123                                    │
│   Run unit tests                                             │
│                                                              │
│ Do you want to proceed?                                      │
│ ❯ 1. Yes                                                     │
│   2. Yes, and don't ask again for npm test commands in /Users/example/projects/agent-office │
│   3. No, and tell Claude what to do differently (esc)        │
╰──────────────────────────────────────────────────────────────╯
`;

const CODEX_PERMISSION = `
  Would you like to run the following command?

  Reason: needs network
  $ curl -H "Authorization: ${"Bear" + "er"} ${FAKE_KEY}" https://api.example.com/v1/x?key=1

› 1. Yes, proceed (y)
  2. Yes, and don't ask again for commands that start with \`curl\` (p)
  3. No, and tell Codex what to do differently (esc)

  Press enter to confirm or esc to cancel
`;

const CLAUDE_EDIT = `
 Edit file
 /Users/example/projects/agent-office/src/server/herdr.ts

 Do you want to make this edit to /Users/example/projects/agent-office/src/server/herdr.ts?
 ❯ 1. Yes
   2. Yes, allow all edits during this session (shift+tab)
   3. No, and tell Claude what to do differently (esc)
`;

const CHOICE = `
 ☐ Approach

Which approach should I take for the banner?

❯ 1. Server-side (Recommended)
     The server works out the question once for everyone
  2. Client-side
     Each browser reads the pane itself
  3. Type something.
────────────────────────────────────────
Enter to select · ↑/↓ to navigate · Esc to cancel
`;

const QUESTION = `
● I looked at both options and the second is simpler.

Should I also update the README for this change?

╭────────────────────────────╮
│ >                          │
╰────────────────────────────╯
  ? for shortcuts
`;

const CHROME_ONLY = `
  Worked for 21m 52s • 9:41 PM

⚠ Heads up, you have less than 25% of your weekly limit left. Run /status for a breakdown.

› Ask Codex to do anything

  GPT-6-Luna high fast · ~/projects
  ? for shortcuts
`;

test('a permission prompt gives the tool and its command, whichever agent asks', () => {
  assert.deepEqual(askingOf(CLAUDE_PERMISSION), { kind: 'permission', text: 'Bash: npm test --token=…' });
  assert.deepEqual(askingOf(CODEX_PERMISSION), { kind: 'permission', text: 'Command: curl -H "Authorization: … …" api.example.com' });
  assert.deepEqual(askingOf(CLAUDE_EDIT), { kind: 'permission', text: 'make this edit to herdr.ts' });
});

test('a choice gives its question, not its options', () => {
  assert.deepEqual(askingOf(CHOICE), { kind: 'choice', text: 'Which approach should I take for the banner?' });
});

test('a plain question is the last one near the bottom, in either language', () => {
  assert.deepEqual(askingOf(QUESTION), { kind: 'question', text: 'Should I also update the README for this change?' });
  assert.deepEqual(askingOf('做好了。\n\n你想先改哪一个？\n\n❯ '), { kind: 'question', text: '你想先改哪一个？' });
  // Only its last sentence: the rest is background.
  assert.equal(askingOf('The tests pass and the build is green. Shall I merge it?')?.text, 'Shall I merge it?');
});

test('a screen without a question gives nothing', () => {
  assert.deepEqual(askingOf('Should I go on?'), { kind: 'question', text: 'Should I go on?' });
  assert.equal(askingOf(CHROME_ONLY), undefined);
  assert.equal(askingOf(''), undefined);
  // A question that has scrolled far up, under a screen of work, is not what he is waiting on.
  assert.equal(askingOf(`Should I go on?\n${Array.from({ length: 20 }, (_, i) => `  step ${i} done`).join('\n')}\n`), undefined);
  // What was typed into the input box is not his question.
  assert.equal(askingOf('❯ why is the sky blue?\n'), undefined);
});

test('what is shown never carries a key, a link or a whole path, and retains the full safe question', () => {
  assert.equal(cleanAsk(`export ${"API" + "_KEY"}=${FAKE_KEY} && go`), 'export API_KEY=… && go');
  assert.equal(cleanAsk(['go -H "Authorization:', 'Bearer', 'test-placeholder-value"'].join(' ')), 'go -H "Authorization: … …"');
  assert.equal(cleanAsk('see https://user:pw@example.com/a/b?token=1#x'), 'see example.com');
  assert.equal(cleanAsk('write /Users/example/projects/secret-client/notes.md'), 'write notes.md');
  assert.equal(cleanAsk('use 9f8e7d6c5b4a39281706f5e4d3c2b1a0'), 'use …');
  // A long but ordinary name stays.
  assert.equal(cleanAsk('open needsyou-detail-banner-long-feature-name.ts'), 'open needsyou-detail-banner-long-feature-name.ts');
  const question = 'Should I ' + 'really '.repeat(40) + 'continue?';
  assert.equal(askingOf(`${question}\n`)!.text, question);
  for (const pane of [CLAUDE_PERMISSION, CODEX_PERMISSION, CLAUDE_EDIT]) assert.doesNotMatch(askingOf(pane)!.text, /\/Users|sk-|abc123|https?:/);
});

const freePort = () => new Promise<number>((resolve) => {
  const s = net.createServer();
  s.listen(0, '127.0.0.1', () => { const port = (s.address() as net.AddressInfo).port; s.close(() => resolve(port)); });
});

test('the real server puts since when and what he asks on a waiting employee, and takes both off when he answers', async (t) => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'office-asking-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const cfg = loadConfig(['--home', home, '--password', 'fixture', '--port', String(await freePort())]);
  cfg.source = 'herdr';
  const agents: HerdrAgent[] = [
    { pane_id: 'w1:p1', workspace_id: 'w1', name: 'perm', agent: 'claude', agent_status: 'blocked', state_change_seq: 1 },
    { pane_id: 'w1:p2', workspace_id: 'w1', name: 'quiet', agent: 'codex', agent_status: 'blocked', state_change_seq: 1 },
    { pane_id: 'w1:p3', workspace_id: 'w1', name: 'busy', agent: 'codex', agent_status: 'working', state_change_seq: 1 },
  ];
  const panes: Record<string, string> = { 'w1:p1': CLAUDE_PERMISSION, 'w1:p2': CHROME_ONLY, 'w1:p3': QUESTION };
  const reads: string[][] = [];
  const office = await startServer(cfg, { herdr: { pollMs: 100_000, eventsFile: path.join(home, 'events.jsonl'), run: async (args) => {
    if (args[0] === 'agent') return JSON.stringify({ result: { agents } });
    if (args[0] === 'workspace') return JSON.stringify({ result: { workspaces: [{ workspace_id: 'w1', label: '工作区' }] } });
    if (args[0] === 'pane') { reads.push(args); return panes[args[2]] ?? ''; }
    return '';
  } } });
  t.after(() => office.shutdown());
  const workers = () => Object.fromEntries(office.floors().flatMap((f) => office.herdr.workers(f)).map((w) => [w.name, w]));
  const settle = async (ok: () => boolean) => { for (let i = 0; i < 100 && !ok(); i++) await new Promise((r) => setTimeout(r, 20)); };
  await settle(() => !!workers().perm?.activity);
  assert.equal(workers().perm.activity, 'Bash: npm test --token=…');
  assert.equal(workers().perm.asking, 'permission');
  assert.ok(workers().perm.waitingSince && Date.now() - workers().perm.waitingSince! < 5000);
  // No question to be found: no question, and no error; it still says since when.
  assert.equal(workers().quiet.activity, undefined);
  assert.ok(workers().quiet.waitingSince);
  // Somebody at work isn't waiting, and his pane is not read for a question.
  assert.equal(workers().busy.waitingSince, undefined);
  assert.equal(workers().busy.activity, undefined);
  assert.ok(!reads.some((a) => a[2] === 'w1:p3' && a.includes('40')));
  // Same wait: the time stays whatever the polls say.
  const since = workers().perm.waitingSince;
  await office.herdr.refresh();
  assert.equal(workers().perm.waitingSince, since);
  // He answers: both go.
  agents[0].agent_status = 'working';
  await office.herdr.refresh();
  assert.equal(workers().perm.waitingSince, undefined);
  assert.equal(workers().perm.activity, undefined);
  assert.equal(workers().perm.asking, undefined);
  // And asks something else: a new wait, a new question.
  agents[0].agent_status = 'blocked';
  agents[0].state_change_seq = 2;
  panes['w1:p1'] = QUESTION;
  await office.herdr.refresh();
  await settle(() => workers().perm.activity !== undefined);
  assert.equal(workers().perm.activity, 'Should I also update the README for this change?');
  assert.equal(workers().perm.asking, 'question');
  assert.ok(workers().perm.waitingSince! >= since!);
});
