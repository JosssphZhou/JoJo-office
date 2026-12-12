import { signedCookie } from './support/visitor-auth.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../src/server/config.js';
import { startServer } from '../src/server/server.js';
import { maskSecrets } from '../src/server/herdr/secrets.js';
import { paneLines } from '../src/server/herdr/search.js';
import { lineNeedle } from '../src/shared/search.js';
import { scrollPlan } from '../src/client/features/live-terminal/find.js';
import type { SearchResults } from '../src/shared/protocol.js';
import type { HerdrAgent } from '../src/server/herdr/mapping.js';

const freePort = () => new Promise<number>(resolve => {
  const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const port = (s.address() as net.AddressInfo).port; s.close(() => resolve(port)); });
});

// Made-up secrets, put together here so no line of this file looks like a real key to a scanner.
const fake = (...parts: string[]) => parts.join('');
const KEY = fake('s', 'k-', 'abcdefghijklmnopqrstuvwx0123456789');
const GH = fake('gh', 'p_', '0123456789abcdefghijklmnopqrstuvwxyz');
const PANES: Record<string, string> = {
  'w1:p1': 'building the thing\nneedle in the chat pane\nexport OPENAI_API_KEY=' + KEY + '\n' + GH + ' is my token\n',
  'w1:p2': 'second pane\nthe needle on the other floor\nthe needle on the other floor\nPASSWORD: hunter2hunter2\n',
  'w2:p1': 'third pane\nanother needle here\n',
};

// The observer used to refuse every /api/ request but two, so the search said "herdr observation is read-only".
test('a herdr floor’s search reads the panes of that floor only, hides secrets before comparing them, and opens no other entrance', async t => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'office-search-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const cfg = loadConfig(['--home', home, '--port', String(await freePort())]); cfg.source = 'herdr';
  // Two floors with people: the project the named panes work in, and 其他 for the pane with no agent name.
  const repo = path.join(home, 'repo'); mkdirSync(repo); execFileSync('git', ['init', '-q'], { cwd: repo });
  const agents: HerdrAgent[] = [
    { pane_id: 'w1:p1', workspace_id: 'w1', agent: 'claude', agent_status: 'working' },
    { pane_id: 'w1:p2', workspace_id: 'w1', name: 'dev', agent: 'codex', agent_status: 'idle', cwd: repo },
    { pane_id: 'w2:p1', workspace_id: 'w2', name: 'ops', agent: 'pi', agent_status: 'idle', cwd: repo },
  ];
  const calls: string[][] = [];
  const everything: string[][] = [];
  const office = await startServer(cfg, { publicDir: path.join(home, 'public'), herdr: { pollMs: 100_000, eventsFile: path.join(home, 'none'), run: async args => {
    calls.push(args); everything.push(args);
    if (args[0] === 'agent') return JSON.stringify({ result: { agents } });
    if (args[0] === 'workspace') return JSON.stringify({ result: { workspaces: [{ workspace_id: 'w1', label: 'one' }, { workspace_id: 'w2', label: 'two' }] } });
    if (args[0] === 'pane' && args[1] === 'read') return PANES[args[2]] ?? '';
    // Only the shell pane keeps history of its own; a program that scrolls for itself reports none.
    if (args[0] === 'pane' && args[1] === 'get') return JSON.stringify({ result: { pane: { scroll: { max_offset_from_bottom: args[2] === 'w1:p2' ? 295 : 0, viewport_rows: 45 } } } });
    return '';
  } } });
  t.after(() => office.shutdown());
  const chat = office.floors().find(f => f.id === 'herdr-other')!;
  const other = office.floors().find(f => f.def.name === 'repo')!;
  assert.deepEqual([office.herdr.workers(chat).length, office.herdr.workers(other).length], [1, 2]);
  const idOf = (floor: typeof chat, name: string) => office.herdr.workers(floor).find(w => w.name === name)!.id;
  const base = `http://127.0.0.1:${cfg.port}`;
  const cookie = await signedCookie(base, office);
  const ask = async (q: string, floorId: string) => {
    const r = await fetch(`${base}/api/search?q=${encodeURIComponent(q)}&floor=${floorId}`, { headers: { cookie } });
    return { status: r.status, body: await r.text() };
  };
  const reads = () => calls.filter(a => a[0] === 'pane' && a[1] === 'read').map(a => a[2]);

  // The search on 其他 reads its pane, the one with no agent name, and nothing of the other floor.
  calls.length = 0;
  const first = await ask('needle', chat.id);
  assert.equal(first.status, 200);
  const found = JSON.parse(first.body) as SearchResults;
  assert.deepEqual(found.terminals.map(h => h.text), ['needle in the chat pane']);
  assert.equal(found.terminals[0].row, 1);
  assert.equal(found.terminals[0].rows, 4);
  assert.equal(found.terminals[0].above, 0, 'a program that scrolls for itself keeps no history herdr could scroll to');
  assert.deepEqual(reads(), ['w1:p1']);

  // The other floor: both its panes, the same line once, and never the chat pane's.
  calls.length = 0;
  const second = JSON.parse((await ask('needle', other.id)).body) as SearchResults;
  assert.deepEqual(second.terminals.map(h => [h.workerId, h.text]).sort(), [[idOf(other, 'dev'), 'the needle on the other floor'], [idOf(other, 'ops'), 'another needle here']].sort());
  assert.deepEqual(reads().sort(), ['w1:p2', 'w2:p1']);
  assert.deepEqual(second.terminals.map(h => [h.workerId === idOf(other, 'dev'), h.above]).sort(), [[false, 0], [true, 295]], 'the shell pane says how much history it has');

  // A second query within a few seconds is answered from what was read, not read again.
  calls.length = 0;
  await ask('pane', other.id);
  assert.deepEqual(reads(), []);

  // No floor, or one that is not there, reads nothing.
  calls.length = 0;
  assert.deepEqual(JSON.parse((await ask('needle', 'nope')).body).terminals, []);
  assert.deepEqual(JSON.parse((await ask('needle', '')).body).terminals, []);
  assert.deepEqual(calls, []);

  // Secrets: the value is hidden in what comes back, and searching for a piece of it finds nothing.
  const named = await ask('OPENAI_API_KEY', chat.id);
  assert.match(named.body, /OPENAI_API_KEY=••••/);
  const token = await ask('is my token', chat.id);
  assert.match(token.body, /ghp_••••/);
  const pw = await ask('password', other.id);
  assert.match(pw.body, /PASSWORD: ••••/);
  for (const piece of [KEY, fake('s', 'k-', 'abcdefghijklmnop'), 'abcdefghijklmnopqrstuvwx', GH.slice(4), 'hunter2']) {
    for (const floor of [chat, other]) {
      const r = await ask(piece, floor.id);
      assert.equal(r.status, 200);
      assert.deepEqual(JSON.parse(r.body).terminals, [], `searching for ${piece} finds nothing`);
    }
  }
  for (const r of [named, token, pw]) {
    assert.ok(!r.body.includes('abcdefghijklmnopqrstuvwx') && !r.body.includes('hunter2'));
  }

  // Nothing but reads: through the whole test herdr was asked only to list (agents, workspaces, tabs, and the machines for the castle's tables) and to read a pane (its text, and how much history it keeps), never to send keys or text, focus, open a control stream or change a pane.
  const verbs = new Set(everything.map(a => a.slice(0, 2).join(' ')));
  assert.deepEqual([...verbs].sort(), ['agent list', 'machine list', 'pane get', 'pane read', 'tab list', 'workspace list']);

  // Every other /api/ request, any method, still stops at the observer.
  calls.length = 0;
  for (const p of ['/api/docs/other', '/api/github', '/api/state', '/api/search/x']) {
    assert.equal((await fetch(base + p)).status, 403, `GET ${p}`);
  }
  // The observer's own page may read terminals (local observer counts as the owner); the only /api/term route takes POST, which stays shut.
  assert.equal((await fetch(base + '/api/term/drop')).status, 405, 'GET /api/term/drop');
  assert.equal((await fetch(base + '/api/term/drop', { method: 'POST', body: '{}' })).status, 403, 'POST /api/term/drop');
  for (const method of ['POST', 'PUT', 'DELETE']) {
    assert.equal((await fetch(`${base}/api/search?q=needle&floor=${chat.id}`, { method, body: method === 'POST' ? '{}' : undefined })).status, 403, `${method} /api/search`);
  }
  assert.equal((await fetch(`${base}/api/search?q=needle&floor=${chat.id}`, { headers: { origin: 'https://foreign.example' } })).status, 403);
  assert.deepEqual(calls, [], 'a refused request reads nothing');
});

test('a pane read for the search has its control characters and image cells removed, and secrets hidden across lines', () => {
  assert.deepEqual(paneLines('a\x1b[31mb\x07c\n\u{10EEEE}̅̅x\n'), ['a[31mbc', 'x']);
  const begin = fake('-----BEGIN RSA PRIV', 'ATE KEY-----');
  const pem = [begin, 'MIIEowIBAAKCAQEA', 'QmFzZTY0Ym9keQ==', fake('-----END RSA PRIV', 'ATE KEY-----'), 'after'].join('\n');
  assert.deepEqual(paneLines(pem), [begin, '••••', '••••', '••••', 'after']);
});

test('maskSecrets hides the value and keeps the name or prefix', () => {
  const cases: [string, string][] = [
    ['API_KEY=abcd1234', 'API_KEY=••••'],
    [fake('export ANTHROPIC_API_KEY="s', 'k-ant-api03-abcdefghijklmnopqrstuv"'), 'export ANTHROPIC_API_KEY="••••"'],
    [fake('{"api', 'Key": "', 'abcdef', '123456"}'), fake('{"api', 'Key": "••••"}')],
    ['token: abc123def', 'token: ••••'],
    [fake('Authorization: Bea', 'rer abcdefghijklmnop1234'), fake('Authorization: Bea', 'rer ••••')],
    [fake('use s', 'k-abcdefghijklmnopqrstu now'), fake('use s', 'k-•••• now')],
    [fake('gh', 'o_abcdefghijklmnopqrstuvwxyz0123'), fake('gh', 'o_••••')],
    [fake('github', '_pat_11ABCDEFG0abcdefghijklmnop'), fake('github', '_pat_••••')],
    [fake('xo', 'xb-1234567890-abcdefghij'), fake('xo', 'xb-••••')],
    [fake('AK', 'IAIOSFODNN7EXAMPLE'), fake('AK', 'IA••••')],
    ['postgres://admin:s3cretpass@db.example/app', 'postgres://admin:••••@db.example/app'],
    [fake('ey', 'JhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghij'), fake('ey', 'J••••')],
  ];
  for (const [from, to] of cases) assert.equal(maskSecrets(from), to);
  for (const plain of ['task-queue is empty', 'ran 12 tests, 0 failed', 'the key point is simple', 'disk-usage report', 'token usage stays low']) assert.equal(maskSecrets(plain), plain);
});

// A pane moves on between the search and the click, so a line is looked for by its own words: the query alone lands on whichever line near it holds the query.
test('a terminal line is found again by its own words, or by its longest visible stretch when it hides a secret', () => {
  assert.equal(lineNeedle('…有三处冲突，我已让它合并解决，同时确认…', '合并'), '有三处冲突，我已让它合并解决，同时确认');
  assert.equal(lineNeedle('export OPENAI_API_KEY=•••• and then some longer tail', 'api_key'), 'and then some longer tail');
  assert.equal(lineNeedle('合并', '合并'), '合并');
});

// The pane is scrolled only where herdr keeps history for it: a program that scrolls for itself (Claude Code, Codex) would take the scroll as its own wheel.
test('a search hit scrolls the pane only as far as herdr keeps history above its screen', () => {
  assert.equal(scrollPlan({ needle: 'x', fromEnd: 30 }, 45), 0, 'already on the screen');
  assert.equal(scrollPlan({ needle: 'x', fromEnd: 100, above: 295 }, 45), 70, 'up until it sits a third of the way down');
  assert.equal(scrollPlan({ needle: 'x', fromEnd: 340, above: 295 }, 45), 295, 'the oldest line there is ends at the top of the screen');
  assert.equal(scrollPlan({ needle: 'x', fromEnd: 340, above: 100 }, 45), undefined, 'beyond the history');
  assert.equal(scrollPlan({ needle: 'x', fromEnd: 200, above: 0 }, 45), undefined, 'a program that scrolls for itself keeps none');
  assert.equal(scrollPlan({ needle: 'x', fromEnd: 200 }, 45), undefined, 'and nothing known means no scroll');
});
