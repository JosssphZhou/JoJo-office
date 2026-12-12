import { signedCookie } from './support/visitor-auth.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../src/server/config.js';
import { startServer } from '../src/server/server.js';
import type { HerdrAgent } from '../src/server/herdr/mapping.js';

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, stdio: 'pipe' });
const freePort = () => new Promise<number>(resolve => {
  const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const port = (s.address() as net.AddressInfo).port; s.close(() => resolve(port)); });
});

// The herdr observer used to refuse every /api/ request but two, so the bookshelf said "herdr observation is
// read-only", and a herdr floor's own folder is an empty stand-in, so it would have had nothing to list anyway.
test('a herdr floor’s bookshelf reads the Markdown and pictures of its project’s main checkout, and nothing else', async t => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'office-shelf-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const repo = path.join(home, 'repo');
  const put = (file: string, text: string) => { mkdirSync(path.dirname(path.join(repo, file)), { recursive: true }); writeFileSync(path.join(repo, file), text); };
  mkdirSync(repo);
  git(repo, 'init', '-q', '-b', 'main');
  put('README.md', '# The repo\n');
  put('docs/features.md', '# Features\n\n![shot](../pic.png)\n');
  put('pic.png', 'not really a png');
  put('.env', 'SECRET=hunter2\n');
  put('secret.txt', 'hunter2\n');
  writeFileSync(path.join(home, 'outside.md'), '# outside\n');
  symlinkSync(path.join(home, 'outside.md'), path.join(repo, 'out.md'));
  symlinkSync(path.join(home, 'outside.md'), path.join(repo, 'docs/out-dir.md'));
  symlinkSync(path.join(repo, '.env'), path.join(repo, 'env.md'));
  symlinkSync(path.join(repo, 'secret.txt'), path.join(repo, 'pic-secret.png'));
  git(repo, 'add', '.');
  git(repo, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'fixture');
  // New in the main checkout only: a pane working in a linked worktree still gets the main checkout's shelf.
  put('main-only.md', '# Only in main\n');
  const worktree = path.join(home, 'worktrees/one');
  git(repo, 'worktree', 'add', '-q', '-b', 'one', worktree);

  const cfg = loadConfig(['--home', path.join(home, 'state'), '--port', String(await freePort())]); cfg.source = 'herdr';
  const agents: HerdrAgent[] = [
    { pane_id: 'w1:p1', workspace_id: 'w1', name: 'dev', cwd: worktree },
    { pane_id: 'w2:p1', workspace_id: 'w2', cwd: home },
  ];
  const office = await startServer(cfg, { publicDir: path.join(home, 'public'), herdr: { pollMs: 100_000, eventsFile: path.join(home, 'none'), run: async args => {
    if (args[0] === 'agent') return JSON.stringify({ result: { agents } });
    if (args[0] === 'workspace') return JSON.stringify({ result: { workspaces: [{ workspace_id: 'w1', label: 'one' }, { workspace_id: 'w2', label: 'two' }] } });
    return '';
  } } });
  t.after(() => office.shutdown());
  const floor = office.floors().find(f => f.def.name === 'repo')!;
  assert.ok(floor, 'the project is a floor');
  const base = `http://127.0.0.1:${cfg.port}`;
  const cookie = await signedCookie(base, office);
  const get = (p: string, floorId = floor.id) => fetch(`${base}${p}${p.includes('?') ? '&' : '?'}floor=${floorId}`, { headers: { cookie } });
  const enc = encodeURIComponent;

  // The shelf lists the main checkout's Markdown, and no other kind of file.
  const list = await get('/api/docs');
  assert.equal(list.status, 200);
  const files = ((await list.json()) as { files: { path: string }[] }).files.map(f => f.path).sort();
  assert.deepEqual(files, ['README.md', 'docs/features.md', 'main-only.md', 'docs/out-dir.md', 'env.md', 'out.md'].sort());

  const doc = await get(`/api/docs/file?path=${enc('docs/features.md')}`);
  assert.equal(doc.status, 200);
  assert.match(((await doc.json()) as { text: string }).text, /# Features/);
  const picture = await get(`/api/docs/picture?path=${enc('pic.png')}`);
  assert.equal(picture.status, 200);
  assert.equal(picture.headers.get('content-type'), 'image/png');

  // Reading anything else is refused: up and out, absolute, through a link out of the folder, and what isn't Markdown or a picture.
  const refused = [
    '../outside.md', 'docs/../../outside.md', path.join(home, 'outside.md'), path.join(repo, 'README.md'),
    'out.md', 'docs/out-dir.md', // links to a Markdown file outside the project
    'env.md', // a link to the .env that is inside it
    '.env', 'secret.txt', '.git/config', 'pic.png', 'docs', 'missing.md',
  ];
  for (const file of refused) {
    const r = await get(`/api/docs/file?path=${enc(file)}`);
    assert.notEqual(r.status, 200, `read ${file}`);
    assert.ok(!(await r.text()).includes('hunter2'), file);
  }
  for (const file of ['../outside.md', path.join(repo, 'pic.png'), 'pic-secret.png', '.env', 'secret.txt', 'README.md', 'missing.png']) {
    const r = await get(`/api/docs/picture?path=${enc(file)}`);
    assert.notEqual(r.status, 200, `picture ${file}`);
  }

  // A floor with no project folder has no shelf, and says so in a code the page translates.
  const lobby = await get('/api/docs', 'herdr-all');
  assert.deepEqual([lobby.status, await lobby.json()], [404, { error: 'no-project' }]);
  assert.equal((await get('/api/docs/file?path=README.md', 'herdr-all')).status, 404);
  assert.equal((await get('/api/docs', 'herdr-nope')).status, 404);

  // The observer still shuts the rest of /api/: only the three bookshelf GETs and the search (tests/herdr-search.test.ts) got in.
  assert.equal((await fetch(`${base}/api/docs?floor=${floor.id}`, { method: 'POST', body: '{}' })).status, 403);
  assert.equal((await get('/api/docs/other?path=README.md')).status, 403);
  assert.equal((await get('/api/docs/')).status, 403);
  assert.equal((await get('/api/github')).status, 403);
  assert.equal((await fetch(`${base}/api/docs?floor=${floor.id}`, { headers: { origin: 'https://foreign.example' } })).status, 403, 'another website may not read the shelf');
});
