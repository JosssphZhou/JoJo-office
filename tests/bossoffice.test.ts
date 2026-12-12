import test from 'node:test';
import assert from 'node:assert/strict';
import type http from 'node:http';
import { BALATRO_PATH, type BalatroReply } from '../src/shared/bossoffice.js';
import { OPEN_ARGS, RUNNING_ARGS, makeLauncher, type Run } from '../src/server/bossoffice/balatro.js';
import { bossOfficeRoute, bossOfficeRoutes, fromThisMachine } from '../src/server/http/routes/bossoffice.js';
import { routes } from '../src/server/http/routes/index.js';
import { observerRequest } from '../src/server/herdr/policy.js';
import type { Ctx } from '../src/server/office/context.js';

/** A `Run` that records every command and answers by its own rules. */
function recorder(answer: (file: string, args: readonly string[]) => { code: number | null; stderr?: string }) {
  const calls: [string, readonly string[]][] = [];
  const run: Run = async (file, args) => {
    calls.push([file, args]);
    const a = answer(file, args);
    return { code: a.code, stderr: a.stderr ?? '' };
  };
  return { calls, run };
}

test('the launcher runs exactly `open -a Balatro` and says the game was not open before', async () => {
  const { calls, run } = recorder((file) => ({ code: file === 'pgrep' ? 1 : 0 }));
  const reply = await makeLauncher(run, 'darwin')();
  assert.deepEqual(reply, { ok: true, wasRunning: false });
  assert.deepEqual(calls, [
    ['pgrep', RUNNING_ARGS],
    ['open', OPEN_ARGS],
  ]);
  assert.deepEqual([...OPEN_ARGS], ['-a', 'Balatro']);
});

test('a game that is already running is brought to the front, and the reply says so', async () => {
  const { run } = recorder(() => ({ code: 0 }));
  assert.deepEqual(await makeLauncher(run, 'darwin')(), { ok: true, wasRunning: true });
});

test('no Balatro installed is a 「missing」 reply, any other failure of `open` is 「failed」', async () => {
  const none = recorder((file) => (file === 'pgrep' ? { code: 1 } : { code: 1, stderr: "Unable to find application named 'Balatro'" }));
  assert.deepEqual(await makeLauncher(none.run, 'darwin')(), { ok: false, error: 'missing' });
  const broken = recorder((file) => (file === 'pgrep' ? { code: 1 } : { code: 1, stderr: 'LSOpenURLsWithRole() failed' }));
  assert.deepEqual(await makeLauncher(broken.run, 'darwin')(), { ok: false, error: 'failed' });
});

test('off a Mac nothing is run at all', async () => {
  const { calls, run } = recorder(() => ({ code: 0 }));
  assert.deepEqual(await makeLauncher(run, 'linux')(), { ok: false, error: 'unsupported' });
  assert.equal(calls.length, 0);
});

test('presses in quick succession start one launch; a later press starts another', async () => {
  const { calls, run } = recorder(() => ({ code: 0 }));
  let t = 1_000_000;
  const launch = makeLauncher(run, 'darwin', () => t);
  await Promise.all([launch(), launch(), launch()]);
  assert.equal(calls.filter(([f]) => f === 'open').length, 1);
  t += 5000;
  await launch();
  assert.equal(calls.filter(([f]) => f === 'open').length, 2);
});

/** The parts of a request the route and the observer look at. */
function request(o: { method?: string; url?: string; remote?: string; host?: string; origin?: string; site?: string }) {
  const headers: Record<string, string> = { host: o.host ?? '127.0.0.1:4680' };
  if (o.origin) headers.origin = o.origin;
  if (o.site) headers['sec-fetch-site'] = o.site;
  return { method: o.method ?? 'POST', url: o.url ?? BALATRO_PATH, headers, socket: { remoteAddress: o.remote ?? '127.0.0.1' } } as unknown as http.IncomingMessage;
}

/** A response that keeps what was sent. */
function response() {
  const got: { status?: number; body?: string } = {};
  const res = {
    writeHead(status: number) {
      got.status = status;
      return res;
    },
    end(body?: string) {
      got.body = body;
    },
  };
  return { res: res as unknown as http.ServerResponse, got };
}

test('only this machine, from a page of this office or from no page, may start the game', () => {
  assert.equal(fromThisMachine(request({})), true);
  assert.equal(fromThisMachine(request({ remote: '::1' })), true);
  assert.equal(fromThisMachine(request({ origin: 'http://127.0.0.1:4680' })), true);
  assert.equal(fromThisMachine(request({ remote: '192.168.1.20' })), false);
  assert.equal(fromThisMachine(request({ origin: 'https://example.com' })), false);
  assert.equal(fromThisMachine(request({ site: 'cross-site' })), false);
});

test('the route answers a launch with the launcher\'s reply and its status, and never launches for a stranger', async () => {
  const sent: BalatroReply[] = [
    { ok: true, wasRunning: false },
    { ok: false, error: 'missing' },
    { ok: false, error: 'unsupported' },
    { ok: false, error: 'failed' },
  ];
  const statuses = [200, 404, 501, 502];
  for (const [i, reply] of sent.entries()) {
    let launched = 0;
    const route = bossOfficeRoute(async () => (launched++, reply));
    const { res, got } = response();
    assert.equal(route.auth, 'session');
    await route.handle({} as Ctx, { req: request({}), res, url: new URL('http://x' + BALATRO_PATH), path: BALATRO_PATH, session: {} } as never);
    assert.equal(got.status, statuses[i]);
    assert.deepEqual(JSON.parse(got.body!), reply);
    assert.equal(launched, 1);
  }
  let launched = 0;
  const route = bossOfficeRoute(async () => (launched++, { ok: true }));
  const { res, got } = response();
  await route.handle({} as Ctx, { req: request({ remote: '10.0.0.5' }), res, url: new URL('http://x'), path: BALATRO_PATH, session: {} } as never);
  assert.equal(got.status, 403);
  assert.equal(launched, 0);
});

test('the route table has this one POST, at the one path, and the real route is the one in the table', () => {
  const mine = routes.filter((r) => r.path === BALATRO_PATH);
  assert.equal(mine.length, 1);
  assert.equal(mine[0], bossOfficeRoutes.balatro);
  assert.equal(mine[0].method, 'POST');
});

/** What the observer check makes of a request on a herdr observation server on 4680. */
function observed(o: Parameters<typeof request>[0]) {
  const ctx = { cfg: { source: 'herdr', host: '127.0.0.1', port: 4680 } } as unknown as Ctx;
  const { res, got } = response();
  const refused = observerRequest(ctx, request(o), res);
  return { refused, status: got.status };
}

test('an observer may POST the one path that starts the game, and no other POST, PUT or DELETE', () => {
  assert.deepEqual(observed({ method: 'POST', url: BALATRO_PATH }), { refused: false, status: undefined });
  assert.deepEqual(observed({ method: 'POST', url: BALATRO_PATH + '/' }), { refused: true, status: 403 });
  assert.deepEqual(observed({ method: 'POST', url: '/boss/other' }), { refused: true, status: 403 });
  assert.deepEqual(observed({ method: 'POST', url: '/api/workers' }), { refused: true, status: 403 });
  assert.deepEqual(observed({ method: 'POST', url: '/login' }), { refused: true, status: 403 });
  assert.deepEqual(observed({ method: 'PUT', url: BALATRO_PATH }), { refused: true, status: 403 });
  assert.deepEqual(observed({ method: 'DELETE', url: BALATRO_PATH }), { refused: true, status: 403 });
});

test('the observer still refuses the game\'s POST from another website or another machine', () => {
  assert.equal(observed({ method: 'POST', origin: 'https://example.com' }).refused, true);
  assert.equal(observed({ method: 'POST', site: 'cross-site' }).refused, true);
  assert.equal(observed({ method: 'POST', remote: '192.168.1.20' }).refused, true);
  assert.equal(observed({ method: 'POST', host: 'evil.example:4680' }).refused, true);
});

// ---- The browser build of the game (server/bossoffice/web.ts) ------------------------------------------------

import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BALATRO_WEB } from '../src/shared/bossoffice.js';
import { balatroWebFile, balatroWebReady } from '../src/server/bossoffice/web.js';

/** A folder like the one scripts/balatro-web/build.sh makes, with a file outside it to try to reach. */
function bundle(t: test.TestContext, withData = true) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'office-balatro-web-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, 'web');
  mkdirSync(path.join(dir, 'theme'), { recursive: true });
  writeFileSync(path.join(dir, 'index.html'), '<html></html>');
  writeFileSync(path.join(dir, 'love.wasm'), 'wasm');
  writeFileSync(path.join(dir, 'theme', 'love.css'), 'body{}');
  if (withData) writeFileSync(path.join(dir, 'game.data'), 'data');
  writeFileSync(path.join(root, 'secret.txt'), 'not for the browser');
  return { root, dir };
}

test('the browser build is offered only once its page and its game data are both there', (t) => {
  assert.equal(balatroWebReady(bundle(t).dir), true);
  assert.equal(balatroWebReady(bundle(t, false).dir), false);
  assert.equal(balatroWebReady(path.join(os.tmpdir(), 'no-such-balatro-web')), false);
});

test('the browser build serves its own files with their types, and the page for the bare folder', (t) => {
  const { dir } = bundle(t);
  assert.equal(balatroWebFile('', dir)?.type, 'text/html; charset=utf-8');
  assert.equal(balatroWebFile('index.html', dir)?.size, '<html></html>'.length);
  assert.equal(balatroWebFile('love.wasm', dir)?.type, 'application/wasm');
  assert.equal(balatroWebFile('theme/love.css', dir)?.type, 'text/css; charset=utf-8');
  assert.equal(balatroWebFile('theme/', dir), undefined);
  assert.equal(balatroWebFile('nothing.js', dir), undefined);
});

test('nothing outside the browser build can be reached through it', (t) => {
  const safe = bundle(t);
  assert.equal(balatroWebFile('index.html', safe.dir)?.type, 'text/html; charset=utf-8');
  const { dir, root } = bundle(t);
  for (const rel of ['../secret.txt', '..%2Fsecret.txt', 'theme/../../secret.txt', '/etc/passwd', '../web2/index.html', path.join('..', path.basename(root), 'secret.txt')]) {
    assert.equal(balatroWebFile(rel, dir), undefined, rel);
  }
});

test('the route table has the browser build\'s status and files, each a GET, and the files route needs this machine', async () => {
  const status = routes.find((r) => r.path === BALATRO_WEB.status);
  const files = routes.find((r) => r.prefix === BALATRO_WEB.prefix);
  assert.ok(status && files);
  assert.equal(status!.method, 'GET');
  assert.equal(files!.method, 'GET');
  // The status route is tried before the files route, which would otherwise take its path too.
  assert.ok(routes.indexOf(status!) < routes.indexOf(files!));
  const { res, got } = response();
  await files!.handle({} as Ctx, { req: request({ method: 'GET', url: BALATRO_WEB.prefix, remote: '10.0.0.5' }), res, url: new URL('http://x'), path: BALATRO_WEB.prefix, session: {} } as never);
  assert.equal(got.status, 403);
});

test('a link inside the browser build that points outside it is not served', (t) => {
  const safe = bundle(t);
  assert.equal(balatroWebFile('index.html', safe.dir)?.type, 'text/html; charset=utf-8');
  const { dir, root } = bundle(t);
  symlinkSync(path.join(root, 'secret.txt'), path.join(dir, 'link.txt'));
  assert.equal(balatroWebFile('link.txt', dir), undefined);
});
