import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import { loadConfig } from '../src/server/config.js';
import { startServer } from '../src/server/server.js';
import { commandName } from '../src/server/herdr/services.js';
import type { HerdrAgent } from '../src/server/herdr/mapping.js';

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, stdio: 'pipe' });
const freePort = () => new Promise<number>(resolve => {
  const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const port = (s.address() as net.AddressInfo).port; s.close(() => resolve(port)); });
});
const SERVER = `import http from 'node:http';
http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end('<title>' + process.env.TITLE + '</title>'); })
  .listen(Number(process.env.PORT), process.env.HOST || '127.0.0.1', () => console.log('up'));
`;

// The Services board and ☰ Services window listed nothing in a herdr office: the servers an employee starts are
// not processes the office started, and herdr gives no process number. Now a server is the floor's whose project
// folder (main checkout or any worktree) it runs in, and the observer lets that one list through.
test('a herdr floor lists the web servers running in its project folders, only as program names, and relays nothing', async t => {
  const home = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'office-services-')));
  const children: ChildProcess[] = [];
  t.after(() => { for (const c of children) c.kill(); rmSync(home, { recursive: true, force: true }); });
  const repo = path.join(home, 'repo');
  mkdirSync(repo);
  git(repo, 'init', '-q', '-b', 'main');
  git(repo, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--allow-empty', '-qm', 'fixture');
  const worktree = path.join(home, 'worktrees/one');
  git(repo, 'worktree', 'add', '-q', '-b', 'one', worktree);
  const other = path.join(home, 'other');
  mkdirSync(other);
  git(other, 'init', '-q', '-b', 'main');
  const outside = path.join(home, 'outside');
  mkdirSync(outside);
  for (const dir of [repo, worktree, other, outside]) writeFileSync(path.join(dir, 'server.mjs'), SERVER);

  // One server in the main checkout, one in a worktree of it (with a secret on its command line), one in
  // another project and one in no project at all, which is on the same machine and must stay unlisted.
  const start = async (cwd: string, title: string, extra: string[] = [], host?: string) => {
    const port = await freePort();
    const child = spawn(process.execPath, ['server.mjs', ...extra], { cwd, env: { ...process.env, PORT: String(port), TITLE: title, ...(host ? { HOST: host } : {}) }, stdio: ['ignore', 'pipe', 'inherit'] });
    children.push(child);
    await new Promise<void>((resolve, reject) => { child.once('error', reject); child.stdout!.once('data', () => resolve()); });
    return port;
  };
  const inMain = await start(repo, 'Main page');
  const inTree = await start(worktree, 'Worktree page', ['--token=hunter2', '--api-key', 'hunter3']);
  const onLoopback6 = await start(worktree, 'IPv6 page', [], '::1').catch(() => 0);
  const inOther = await start(other, 'Other page');
  const inNone = await start(outside, 'Nowhere page');

  const cfg = loadConfig(['--home', path.join(home, 'state'), '--port', String(await freePort())]); cfg.source = 'herdr';
  const agents: HerdrAgent[] = [
    { pane_id: 'w1:p1', workspace_id: 'w1', name: 'dev', cwd: worktree },
    { pane_id: 'w2:p1', workspace_id: 'w2', name: 'dev2', cwd: other },
    { pane_id: 'w3:p1', workspace_id: 'w3', cwd: home },
  ];
  const office = await startServer(cfg, { publicDir: path.join(home, 'public'), herdr: { pollMs: 100_000, eventsFile: path.join(home, 'none'), projectsFile: path.join(home, 'none.toml'), run: async args => {
    if (args[0] === 'agent') return JSON.stringify({ result: { agents } });
    if (args[0] === 'workspace') return JSON.stringify({ result: { workspaces: [{ workspace_id: 'w1', label: 'one' }, { workspace_id: 'w2', label: 'two' }, { workspace_id: 'w3', label: 'three' }] } });
    return '';
  } } });
  t.after(() => office.shutdown());
  const floor = office.floors().find(f => f.def.name === 'repo')!;
  const otherFloor = office.floors().find(f => f.def.name === 'other')!;
  assert.ok(floor && otherFloor, 'both projects are floors');
  const base = `http://127.0.0.1:${cfg.port}`;
  const list = async () => ((await (await fetch(`${base}/api/services`)).json()) as { items: { port: number; title: string; command: string; worker?: string; floor?: string }[] }).items;

  // The scan and the probe of each front page take a moment after the office starts; the list is looked at again every few seconds.
  const want = [inMain, inTree, inOther, ...(onLoopback6 ? [onLoopback6] : [])].sort((a, b) => a - b);
  const deadline = Date.now() + 20_000;
  let items = await list();
  while (items.map(i => i.port).join() !== want.join() && Date.now() < deadline) { await new Promise(r => setTimeout(r, 500)); items = await list(); }
  assert.deepEqual(items.map(i => i.port), want, 'the project servers are listed and the one outside every project is not');
  assert.ok(!items.some(i => i.port === inNone || i.port === cfg.port), 'a server outside every project, and the office itself, are not listed');
  const byPort = new Map(items.map(i => [i.port, i]));
  assert.equal(byPort.get(inMain)!.floor, 'repo');
  assert.equal(byPort.get(inTree)!.floor, 'repo', 'a worktree of the project is the project');
  assert.equal(byPort.get(inOther)!.floor, 'other');
  assert.equal(byPort.get(inTree)!.title, 'Worktree page');
  // Only the script's name: the arguments, where keys are passed, never leave the machine.
  assert.equal(byPort.get(inTree)!.command, 'server.mjs');
  const raw = await (await fetch(`${base}/api/services`)).text();
  assert.ok(!raw.includes('hunter2') && !raw.includes('hunter3') && !raw.includes('--token'), 'no argument is in the answer');

  // Each floor's page gets its own project's servers; the lobby and a floor with none, nothing.
  const welcome = async (floorId?: string) => {
    const ws = new WebSocket(base.replace('http', 'ws') + '/ws' + (floorId ? `?floor=${floorId}` : ''), { origin: base });
    t.after(() => ws.terminate());
    const msg = await new Promise<any>((resolve, reject) => { ws.on('message', raw => { const m = JSON.parse(raw.toString()); if (m.t === 'welcome') resolve(m); }); ws.once('error', reject); });
    return msg.services.items as { port: number; command: string }[];
  };
  assert.deepEqual((await welcome(floor.id)).map(s => s.port).sort(), [inMain, inTree, ...(onLoopback6 ? [onLoopback6] : [])].sort((a, b) => a - b));
  assert.deepEqual((await welcome(otherFloor.id)).map(s => s.port), [inOther]);
  assert.deepEqual(await welcome(), [], 'the lobby has no project folder');
  const lobbyAndOthers = JSON.stringify(await welcome());
  assert.ok(!lobbyAndOthers.includes('hunter'));

  // A server that stops leaves the list.
  children[0].kill();
  const gone = Date.now() + 20_000;
  while ((await list()).some(i => i.port === inMain) && Date.now() < gone) await new Promise(r => setTimeout(r, 500));
  assert.ok(!(await list()).some(i => i.port === inMain), 'a stopped server is no longer listed');

  // The observer lets the one list through and nothing else: no other /api/ GET, no POST, no other website.
  assert.equal((await fetch(`${base}/api/services`, { method: 'POST', body: '{}' })).status, 403);
  assert.equal((await fetch(`${base}/api/services/`)).status, 403);
  assert.equal((await fetch(`${base}/api/services/kill?port=${inMain}`)).status, 403);
  assert.equal((await fetch(`${base}/api/github?x=1`)).status, 403);
  assert.equal((await fetch(`${base}/api/services`, { headers: { origin: 'https://foreign.example' } })).status, 403, 'another website may not read the list');
  assert.equal(await statusWithHost(base, '/api/services', `foreign.example:${cfg.port}`), 403);

  // Nothing is relayed to a server through the office, however it is asked: it is the page of the office or an error, never the server's.
  for (const port of [inMain, inTree]) {
    assert.equal(await statusWithHost(base, '/', `localhost:${port}`), 403, `Host naming the server on ${port}`);
    const text = await (await fetch(`${base}/`, { headers: { 'x-agent-office-service': String(port) } })).text();
    assert.ok(!/Main page|Worktree page/.test(text), `relay header for ${port}`);
  }
});

const statusWithHost = (base: string, p: string, host: string) => new Promise<number | undefined>((resolve, reject) => {
  const req = http.get(base + p, { headers: { host } }, res => { res.resume(); resolve(res.statusCode); });
  req.on('error', reject);
});

test('a command is shown as its program, or the script an interpreter runs, and never its arguments', () => {
  const cases: [string, string][] = [
    ['/opt/homebrew/bin/node /w/node_modules/.bin/vite --port 5173 --token=abc', 'vite'],
    ['node --require /x/tsx/preflight.cjs --import file:///x/loader.mjs src/server/cli.ts --password hunter2', 'cli.ts'],
    ['/usr/bin/python3 -m http.server 8000 --bind 127.0.0.1', 'python3 -m http.server'],
    ['python3 serve.py --secret hunter2', 'python3 serve.py'],
    ['/w/node_modules/.bin/next-server (v14.2.3)', 'next-server'],
    ['/usr/local/bin/http-server -p 8080 --auth user:hunter2', 'http-server'],
    ['node -e require("http").createServer().listen(1)', 'node'],
    ['bun run --hot /w/dev.ts --key=hunter2', 'dev.ts'],
    ['', ''],
  ];
  for (const [args, shown] of cases) {
    assert.equal(commandName(args), shown, args);
    assert.ok(!commandName(args).includes('hunter'), args);
  }
});
