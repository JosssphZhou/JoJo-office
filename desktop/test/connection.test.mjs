import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createServer as createTcpServer } from 'node:net';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { promisify } from 'node:util';
import path from 'node:path';
import { Connection, isReady, kickstarter } from '../service.mjs';
import { OFFICE } from '../security.mjs';
import { terminalMode, renderPolicy } from '../../src/client/render-policy.ts';

test('the first-person entry uses the normal browser render policy inside Electron', async () => {
  let loaded;
  const connection = new Connection({ ready: async () => true,
    start: async () => assert.fail('live service must not be restarted'),
    waiting: async () => {}, load: async url => { loaded = url; } });
  await connection.tick();
  assert.equal(loaded, `${OFFICE}/?tb=0`);
  const native = renderPolicy(terminalMode(new URL(loaded).search, 'Chrome Electron/44.5.1'));
  assert.deepEqual(native, { pixelRatio: 2, shadowSize: 2048, outlines: true, activeFps: 60, blurFps: 60, blurBatteryFps: 30 });
});

test('HTTP health refuses redirects, errors and non-office bodies before accepting a restored service', async () => {
  let status = 503;
  let body = '{"ok":true}';
  const server = createServer((request, response) => {
    assert.equal(request.url, '/api/health');
    response.writeHead(status, { 'Content-Type': 'application/json', Location: 'https://example.com/' });
    response.end(body);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  try {
    assert.equal(await isReady(url), false);
    status = 302;
    assert.equal(await isReady(url), false);
    status = 200;
    body = '<html>not the office</html>';
    assert.equal(await isReady(url), false);
    body = '{"ok":true}';
    assert.equal(await isReady(url), true);
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
  assert.equal(await isReady(url), false);
});

test('outage shows waiting, failed launch retries, recovery preserves view without restarting live service', async () => {
  let healthy = false;
  let now = 0;
  let starts = 0;
  const pages = [];
  const connection = new Connection({ ready: async () => healthy, now: () => now,
    start: async () => { starts++; throw new Error('launchd job not installed'); },
    load: async url => { pages.push(url); }, waiting: async () => { pages.push('waiting'); } });
  await connection.tick();
  assert.equal(pages.at(-1), 'waiting');
  assert.equal(starts, 1);
  await connection.tick();
  assert.equal(starts, 1);
  now = 30_000;
  await connection.tick();
  assert.equal(starts, 2);
  healthy = true;
  connection.path = '/?overview';
  await connection.tick();
  assert.equal(pages.at(-1), `${OFFICE}/?overview=&tb=0`);
  assert.equal(terminalMode(new URL(pages.at(-1)).search, 'Chrome Electron/44.5.1'), false);
  await connection.tick();
  assert.equal(starts, 2);
  healthy = false;
  await connection.tick();
  assert.equal(pages.at(-1), 'waiting');
  healthy = true;
  await connection.tick();
  assert.equal(pages.at(-1), `${OFFICE}/?overview=&tb=0`);
  connection.stop();
  const count = pages.length;
  await connection.tick();
  assert.equal(pages.length, count);
});

test('a page load failure recovers even if health stays green; close cancels an in-flight probe', async () => {
  let fail = true;
  let waiting = 0;
  const connection = new Connection({ ready: async () => true,
    start: async () => assert.fail('live service must not be restarted'),
    load: async () => { if (fail) throw new Error('navigation failed'); },
    waiting: async () => { waiting++; } });
  await connection.tick();
  assert.equal(waiting, 1);
  assert.equal(connection.online, false);
  fail = false;
  await connection.tick();
  assert.equal(connection.online, true);
  let done;
  connection.ready = () => new Promise(resolve => { done = resolve; });
  const pending = connection.tick();
  connection.stop();
  done(false);
  await pending;
  assert.equal(waiting, 1);
});

test('switching views during a slow load retains the latest menu choice', async () => {
  let release;
  const pages = [];
  const connection = new Connection({ ready: async () => true,
    start: async () => assert.fail('live service must not be restarted'),
    waiting: async () => {},
    load: async url => { pages.push(url); await new Promise(resolve => { release = resolve; }); } });
  const first = connection.tick();
  await new Promise(resolve => setImmediate(resolve));
  connection.navigate('/?overview');
  release();
  await first;
  assert.equal(connection.online, false);
  connection.load = async url => { pages.push(url); };
  await connection.tick();
  assert.equal(pages.at(-1), `${OFFICE}/?overview=&tb=0`);
  assert.equal(connection.online, true);
});

test('with no launchd job set the client only waits: it never tries to start anything', async () => {
  assert.equal(kickstarter(undefined), null);
  assert.equal(kickstarter(''), null);
  let healthy = false;
  let now = 0;
  const pages = [];
  const connection = new Connection({ ready: async () => healthy, now: () => now, start: kickstarter(undefined),
    load: async url => { pages.push(url); }, waiting: async () => { pages.push('waiting'); } });
  await connection.tick();
  now = 60_000;
  await connection.tick();
  assert.deepEqual(pages, ['waiting', 'waiting']);
  healthy = true;
  await connection.tick();
  assert.equal(pages.at(-1), `${OFFICE}/?tb=0`);
});

test('with a launchd job set the client starts that job, without -k, and no other', async () => {
  const calls = [];
  const start = kickstarter('com.example.office', async (...call) => { calls.push(call); }, 501);
  await start();
  assert.deepEqual(calls, [['/bin/launchctl', ['kickstart', 'gui/501/com.example.office'], { timeout: 5000 }]]);
  assert.ok(!calls[0][1].includes('-k'));
});

const electron = path.resolve('desktop/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron');
test('an office resetting the health check mid-connect is just not ready, with no uncaught exception in Electron', { skip: !existsSync(electron) && 'no Electron in this checkout' }, async () => {
  // Electron 44's Node (24.21) fetch sets the socket's type of service before writing and throws EINVAL from inside the
  // socket's event on a reset socket: an uncaught exception, which Electron shows as a dialog over the office (10-08).
  const server = createTcpServer(socket => { socket.on('error', () => {}); setTimeout(() => socket.resetAndDestroy(), 20); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const { stdout } = await promisify(execFile)(electron, [path.resolve('desktop/test/health-reset-host.mjs'), `http://127.0.0.1:${server.address().port}`],
      { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, timeout: 20_000 });
    assert.deepEqual(JSON.parse(stdout), { ready: false, uncaught: null });
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
