// Opt-in, local reads and fallback checks; installations and extraction output are fixtures.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { LocalPingAssets, LOCAL_ASSET_FILES, LOCAL_PING_PATH } from '../src/server/ping/local-assets.js';
import { gameCandidates, GAME_WAD } from '../src/server/ping/install.js';
import { awayOffice } from './support/away-office.js';

const fixture = (t: test.TestContext) => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'ping-local-test-')); t.after(() => rmSync(home, { recursive: true, force: true }));
  const game = path.join(home, 'game'); mkdirSync(path.dirname(path.join(game, GAME_WAD)), { recursive: true });
  writeFileSync(path.join(game, GAME_WAD), 'synthetic archive');
  return { home, game };
};
const fill = (out: string) => { for (const name of LOCAL_ASSET_FILES) writeFileSync(path.join(out, name), name.endsWith('.png') ? Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]) : Buffer.from('RIFF\0\0\0\0WAVE')); };

test('local extraction is off by default, opt-in is saved, concurrent reads extract once, and restart uses cache', async t => {
  const { home, game } = fixture(t); let calls = 0;
  const options = { env: {}, candidates: () => [game], extract: async (_root: string, out: string) => { calls++; await new Promise(r => setTimeout(r, 15)); fill(out); } };
  const assets = new LocalPingAssets(home, options);
  assert.deepEqual(await assets.state(), { enabled: false, pingAssets: false, source: 'default', status: 'off' });
  assert.equal(calls, 0); assert.equal(existsSync(path.join(home, 'ping-local-assets')), false);
  const on = assets.set(true); const dirs = await Promise.all([assets.directory(), assets.directory()]);
  assert.equal((await on).source, 'game'); assert.equal(dirs[0], dirs[1]); assert.equal(calls, 1);
  const restored = new LocalPingAssets(home, options); assert.equal((await restored.state()).source, 'game'); assert.equal(calls, 1);
  assert.equal((await restored.set(false)).pingAssets, false); assert.equal(existsSync(path.join(home, 'ping-local.json.bak')), true);
});

test('missing installations, extraction failures and incomplete output fall back; personal assets keep priority', async t => {
  const { home, game } = fixture(t);
  const missing = new LocalPingAssets(home, { env: {}, candidates: () => [] });
  assert.deepEqual(await missing.set(true), { enabled: true, pingAssets: false, source: 'default', status: 'missing' });
  const bad = new LocalPingAssets(home, { env: {}, candidates: () => [game], extract: async () => { throw Error('fixture failure'); } });
  assert.equal((await bad.set(true)).status, 'failed'); assert.equal((await bad.state()).pingAssets, false);
  const incomplete = new LocalPingAssets(home, { env: {}, candidates: () => [game], extract: async (_root, out) => { writeFileSync(path.join(out, 'partial.png'), 'partial'); } });
  assert.equal((await incomplete.set(true)).source, 'default');
  const personal = new LocalPingAssets(home, { env: { AGENT_OFFICE_PING_ASSETS: '/personal/assets' }, candidates: () => { throw Error('must not inspect game'); } });
  assert.equal(await personal.directory(), '/personal/assets'); assert.equal((await personal.set(false)).source, 'personal');
});

test('default locations include Windows and macOS installations, with an absolute custom location first', () => {
  const win = gameCandidates('win32', { SystemDrive: 'C:', AGENT_OFFICE_PING_GAME_DIR: 'Z:\\My Game' }, 'C:\\Users\\Test');
  assert.equal(win[0], 'Z:\\My Game'); assert.ok(win.includes('C:\\Riot Games\\League of Legends')); assert.ok(win.includes('D:\\Riot Games\\League of Legends'));
  const mac = gameCandidates('darwin', {}, '/Users/Test');
  assert.ok(mac.includes('/Applications/League of Legends.app/Contents/LoL')); assert.ok(mac.includes('/Users/Test/Applications/League of Legends.app/Contents/LoL'));
  assert.deepEqual(gameCandidates('linux', { AGENT_OFFICE_PING_GAME_DIR: '../relative' }), []);
});

test('real local observer API accepts only a boolean switch, exposes no paths, and extraction failure uses defaults', async t => {
  const { home, game } = fixture(t);
  const previous = { assets: process.env.AGENT_OFFICE_PING_ASSETS, game: process.env.AGENT_OFFICE_PING_GAME_DIR, python: process.env.AGENT_OFFICE_PING_PYTHON };
  delete process.env.AGENT_OFFICE_PING_ASSETS; process.env.AGENT_OFFICE_PING_GAME_DIR = game;
  // Failure is deterministic and never executes any installed tool or reads a real game.
  process.env.AGENT_OFFICE_PING_PYTHON = path.join(home, 'missing-python');
  t.after(() => { for (const [key, value] of Object.entries({ AGENT_OFFICE_PING_ASSETS: previous.assets, AGENT_OFFICE_PING_GAME_DIR: previous.game, AGENT_OFFICE_PING_PYTHON: previous.python })) if (value === undefined) delete process.env[key]; else process.env[key] = value; });
  const o = await awayOffice(t);
  const state = await (await fetch(o.base + LOCAL_PING_PATH)).json() as any;
  assert.equal(state.enabled, false); assert.equal(state.pingAssets, false);
  const post = (body: object, origin = o.base) => fetch(o.base + LOCAL_PING_PATH, { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  assert.equal((await post({ enabled: 'yes' })).status, 400);
  assert.equal((await post({ enabled: true }, 'https://outside.invalid')).status, 403);
  const response = await post({ enabled: true }); assert.equal(response.status, 200);
  const on = await response.json() as any; assert.deepEqual(on, { enabled: true, pingAssets: false, source: 'default', status: 'failed' });
  assert.ok(!JSON.stringify(on).includes(home)); assert.equal((await post({ enabled: false })).status, 200);
  assert.equal((await fetch(o.base + '/ping-assets/sample.png')).status, 404);
});
