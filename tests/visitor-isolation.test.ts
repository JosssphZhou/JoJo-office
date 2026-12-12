// The visitor office (`agent-office visitor`) must not load the office's own server: no herdr source,
// no workers or terminals, no GitHub, Linear, hook server, accounts or config, and no way to run a
// program. Loaded and then switched off would not be enough, so this checks what is loaded at all:
// once by reading the imports from its entry, and once by starting it and writing down every module
// the process really resolves (tests/support/trace-imports.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.join(import.meta.dirname, '..');
const entry = path.join(root, 'src/server/visitor/main.ts');
const rel = (file: string) => path.relative(root, file).split(path.sep).join('/');

/**
 * Every module of the office's server the visitor server may load, and nothing else of src/server:
 * its own folder, the pets and the toys, the two helpers that serve the client bundle, and the handlers
 * that pass visitors' moves between browsers. A new import has to be put here on purpose.
 */
const SERVER_ALLOWED = new Set([
  'src/server/ping/broadcast.ts',
  'src/server/lan-visitor/output.ts',
  'src/server/visitor-rules/policy.ts',
  'src/server/visitor-rules/http.ts',
  'src/server/cat.ts',
  'src/server/court.ts',
  'src/server/dice.ts',
  'src/server/dog.ts',
  'src/server/garage.ts',
  'src/server/jukebox.ts',
  'src/server/petmood/order.ts',
  'src/server/http/static.ts',
  'src/server/http/util.ts',
  'src/server/office/client.ts',
  'src/server/office/input.ts',
  'src/server/ws/handlers/ball.ts',
  'src/server/ws/handlers/car.ts',
  'src/server/ws/handlers/cat.ts',
  'src/server/ws/handlers/common.ts',
  'src/server/ws/handlers/dice.ts',
  'src/server/ws/handlers/dog.ts',
  'src/server/ws/handlers/jukebox.ts',
  'src/server/ws/handlers/presence.ts',
  'src/server/ws/handlers/rooftop.ts',
]);
const allowed = (file: string) => file.startsWith('src/shared/') || file.startsWith('src/server/visitor/') || SERVER_ALLOWED.has(file);

/** Node's own modules the visitor server uses: files (the bundle, the toys' folder), HTTP, hashing. None of them starts a program. */
const BUILTINS = new Set(['node:fs', 'node:path', 'node:os', 'node:http', 'node:crypto', 'node:url']);
/** The one package it loads: the WebSocket server. */
const PACKAGES = new Set(['ws']);

/** What a source file loads at run time: its imports and re-exports that aren't type-only, and any `import()`. */
function importsOf(file: string): string[] {
  const src = readFileSync(file, 'utf8');
  const out: string[] = [];
  for (const m of src.matchAll(/^\s*(?:import|export)\s+([^'"]*?)\s*from\s+'([^']+)'|^\s*import\s+'([^']+)'/gm)) {
    const clause = (m[1] ?? '').trim();
    // `import type …`, `export type …`, and braces in which every name is a type are gone once compiled.
    const typeOnly = /^type\s/.test(clause) || (/^\{[^}]*\}$/.test(clause) && clause.slice(1, -1).split(',').every((name) => !name.trim() || /^type\s/.test(name.trim())));
    if (!typeOnly) out.push(m[2] ?? m[3]);
  }
  for (const m of src.matchAll(/\bimport\(\s*([^)]*)\)/g)) {
    const literal = /^'([^']+)'$/.exec(m[1].trim());
    assert.ok(literal, `${rel(file)} has an import() of something that isn't a plain string: ${m[0]}`);
    out.push(literal[1]);
  }
  return out;
}

test('the visitor server imports none of the office\'s own server: no herdr, no workers, no terminals, nothing that runs a program', () => {
  const seen = new Set<string>();
  const builtins = new Set<string>();
  const packages = new Set<string>();
  const todo = [entry];
  while (todo.length) {
    const file = todo.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    assert.ok(allowed(rel(file)), `the visitor server loads ${rel(file)}, which is not on its list (tests/visitor-isolation.test.ts)`);
    for (const spec of importsOf(file)) {
      if (spec.startsWith('node:')) builtins.add(spec);
      else if (spec.startsWith('.')) {
        const target = path.resolve(path.dirname(file), spec.replace(/\.js$/, '.ts'));
        assert.ok(existsSync(target) && statSync(target).isFile(), `${rel(file)} imports ${spec}, which is not there`);
        todo.push(target);
      } else packages.add(spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0]);
    }
  }
  const files = [...seen].map(rel);
  // It reaches the things it is made of...
  for (const expected of ['src/server/visitor/server.ts', 'src/server/visitor/demo/director.ts', 'src/server/dog.ts', 'src/server/ws/handlers/presence.ts']) assert.ok(files.includes(expected), `the walk reaches ${expected}`);
  // ...and none of what the real office is made of.
  for (const file of files) {
    assert.doesNotMatch(file, /^src\/server\/(herdr|workers|live-terminal|linear|boardbots|hooks|providers|tunnel|bossoffice|serverroom|projector|office\/(core|services|floors|navigation|gates|views|people|messaging|timers)|ws\/(connection|dispatch|upgrade)|http\/(router|routes))/, `${file} is the office's own`);
    assert.doesNotMatch(file, /^src\/server\/(server|cli|config|floor|building|github|signins|accounts|auth|ptys|ptyhost|changes|docs|clone|worktrees|upgrade|setup|relay|services|machine|sky|maps|theme|history|decor|whiteboard|webhook|limits|usage|queue|meetings|tasks)\.ts$/, `${file} is the office's own`);
  }
  assert.deepEqual([...builtins].filter((b) => !BUILTINS.has(b)), [], 'only files, HTTP and hashing from Node itself: no child_process, no net, no worker_threads');
  assert.deepEqual([...packages].filter((p) => !PACKAGES.has(p)), [], 'ws is the only package it loads');
});

test('a running visitor server has resolved no module of the office\'s own, and no child_process', async (t) => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'office-visitor-trace-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const publicDir = path.join(home, 'public');
  mkdirSync(publicDir);
  writeFileSync(path.join(publicDir, 'index.html'), '<!doctype html><html><head><title>office</title></head><body></body></html>');
  const trace = path.join(home, 'imports.tsv');
  writeFileSync(trace, '');
  const child = spawn(process.execPath, ['--import', 'tsx', '--import', pathToFileURL(path.join(root, 'tests/support/trace-imports.mjs')).href, entry, '--port', '0', '--public', publicDir, '--state', path.join(home, 'state')], {
    cwd: root,
    env: { ...process.env, TRACE_IMPORTS: trace, AGENT_OFFICE_BOSS_MODE: '1', AGENT_OFFICE_TASK_ROOTS: home, AGENT_OFFICE_KING: 'Visitor Test Boss', AGENT_OFFICE_PRESENCE_FILE: path.join(home, 'presence.json') },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => void child.kill('SIGKILL'));
  let out = '';
  child.stdout.on('data', (b) => (out += b));
  child.stderr.on('data', (b) => (out += b));
  const port = await new Promise<number>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`the visitor server didn't start:\n${out}`)), 60_000);
    child.stdout.on('data', () => {
      const m = /http:\/\/localhost:(\d+)/.exec(out);
      if (!m) return;
      clearTimeout(timer);
      resolve(Number(m[1]));
    });
    child.once('exit', (code) => reject(new Error(`the visitor server exited (${code}):\n${out}`)));
  });
  // The printed start-up line says what it is.
  assert.match(out, /demo data only: no agents, no panes, no files of this machine/);
  // Use it a little, so anything loaded on demand is loaded: the page, a demo answer, and a visitor walking in.
  assert.equal((await fetch(`http://127.0.0.1:${port}/`)).status, 200);
  assert.equal((await fetch(`http://127.0.0.1:${port}/boardbots?floor=herdr-all&kind=queue`)).status, 200);
  const { default: WebSocket } = await import('ws');
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?name=Tracer`);
  await new Promise<void>((resolve, reject) => {
    ws.once('message', () => resolve());
    ws.once('error', reject);
  });
  assert.equal((await fetch(`http://127.0.0.1:${port}/away`)).status, 404);
  ws.send(JSON.stringify({ t: 'away.ride' }));
  ws.send(JSON.stringify({ t: 'chat', text: 'hello' }));
  ws.send(JSON.stringify({ t: 'term.input', workerId: 'demo-all-1', data: 'echo no\r' }));
  await new Promise((r) => setTimeout(r, 300));
  ws.close();
  assert.equal(existsSync(path.join(home, 'presence.json')), false);

  const lines = readFileSync(trace, 'utf8').split('\n').filter(Boolean).map((l) => l.split('\t'));
  const src = pathToFileURL(path.join(root, 'src')).href + '/';
  const mine = lines.filter(([, parent]) => parent.startsWith(src));
  assert.ok(mine.length > 30, `the trace saw the server's own imports (${mine.length})`);
  for (const [spec, parent, url] of mine) {
    const from = rel(fileURLToPath(parent));
    if (url.startsWith('node:')) assert.ok(BUILTINS.has(url), `${from} loaded ${url}`);
    else if (url.includes('/node_modules/')) assert.ok(PACKAGES.has(/\/node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(url)![1]), `${from} loaded ${spec}`);
    else assert.ok(allowed(rel(fileURLToPath(url))), `${from} loaded ${rel(fileURLToPath(url))}`);
  }
  const all = lines.map(([, , url]) => url).join('\n');
  assert.doesNotMatch(all, /src\/server\/boss-queue|src\/server\/away|src\/server\/herdr|src\/server\/workers|src\/server\/live-terminal|node-pty|src\/server\/server\.ts|src\/server\/config\.ts/);
});
