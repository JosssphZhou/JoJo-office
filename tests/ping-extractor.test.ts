// Optional end-to-end extraction, with synthetic WAD/TEX/banks and a fixture WEM decoder.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { LocalPingAssets, LOCAL_ASSET_FILES } from '../src/server/ping/local-assets.js';

test('real extraction reads a local WAD, decodes textures and sound banks, and caches all scene assets', { skip: !process.env.PING_EXTRACT_PYTHON, timeout: 120000 }, async t => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'office-ping-extract-'));
  let office: Awaited<ReturnType<typeof import('../src/server/server.js').startServer>> | undefined;
  t.after(() => { office?.shutdown(); rmSync(home, { recursive: true, force: true }); });
  const root = path.join(import.meta.dirname, '..'), game = path.join(home, 'game'), decoder = path.join(home, 'vgmstream-fixture');
  const python = process.env.PING_EXTRACT_PYTHON!;
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('HERDR_')));
  execFileSync(python, [path.join(root, 'tests/support/ping-game-fixture.py'), root, game, decoder], { env });
  const { loadConfig } = await import('../src/server/config.js');
  const { startServer } = await import('../src/server/server.js');
  const { NO_FEATURES } = await import('../src/shared/features.js');
  const net = await import('node:net');
  const port = await new Promise<number>(resolve => { const server = net.createServer(); server.listen(0, '127.0.0.1', () => { const value = (server.address() as import('node:net').AddressInfo).port; server.close(() => resolve(value)); }); });
  const cfg = loadConfig(['--home', path.join(home, 'state'), '--host', '127.0.0.1', '--port', String(port), '--password', 'extract-test-only']); cfg.source = 'native';
  const Assets: typeof LocalPingAssets = process.env.PING_EXTRACT_BUILT ? (await import(new URL('../dist/server/server/ping/local-assets.js', import.meta.url).href)).LocalPingAssets : LocalPingAssets;
  const assets = new Assets(cfg.dataDir, { env: { ...env, AGENT_OFFICE_PING_GAME_DIR: game, AGENT_OFFICE_PING_PYTHON: python, AGENT_OFFICE_PING_VGMSTREAM: decoder } });
  assert.equal((await assets.state()).enabled, false);
  assert.deepEqual(await assets.set(true), { enabled: true, pingAssets: true, source: 'game', status: 'ready' });
  const dir = (await assets.directory())!;
  for (const name of LOCAL_ASSET_FILES) assert.ok(readFileSync(path.join(dir, name)).length > 40, name);
  const result = execFileSync(python, ['-c', 'from PIL import Image; import sys; im=Image.open(sys.argv[1]); assert im.size==(4,4); assert im.getpixel((0,0))==(255,0,0,255); print("decoded DXT5 texture: 4x4 opaque red")', path.join(dir, 'push.png')], { env, encoding: 'utf8' });
  console.log(result.trim());
  const restored = new LocalPingAssets(cfg.dataDir, { env: { ...env, AGENT_OFFICE_PING_GAME_DIR: game }, extract: async () => { throw Error('cached output must avoid extraction'); } });
  assert.equal((await restored.state()).status, 'ready');
  const names = ['AGENT_OFFICE_PING_ASSETS', 'AGENT_OFFICE_PING_GAME_DIR', 'AGENT_OFFICE_PING_PYTHON', 'AGENT_OFFICE_PING_VGMSTREAM'];
  const previous = names.map(name => process.env[name]);
  delete process.env.AGENT_OFFICE_PING_ASSETS;
  process.env.AGENT_OFFICE_PING_GAME_DIR = game; process.env.AGENT_OFFICE_PING_PYTHON = python; process.env.AGENT_OFFICE_PING_VGMSTREAM = decoder;
  t.after(() => { names.forEach((name, i) => { if (previous[i] === undefined) delete process.env[name]; else process.env[name] = previous[i]; }); });
  const publicDir = path.join(home, 'public'); mkdirSync(publicDir); writeFileSync(path.join(publicDir, 'index.html'), '<head></head>');
  office = await startServer(cfg, { publicDir, features: NO_FEATURES });
  const base = `http://127.0.0.1:${port}`;
  assert.equal((await (await fetch(base + '/ping-assets/local')).json() as any).source, 'game');
  const image = await fetch(base + '/ping-assets/push.png'); assert.equal(image.status, 200);
  assert.deepEqual(Buffer.from(await image.arrayBuffer()), readFileSync(path.join(dir, 'push.png')));
  const login = await fetch(base + '/api/link', { method: 'POST', headers: { origin: base, 'content-type': 'application/json' }, body: JSON.stringify({ key: office.signInLink().split('key=')[1] }) });
  const cookie = login.headers.get('set-cookie')!.split(';')[0];
  assert.match(await (await fetch(base + '/', { headers: { cookie } })).text(), /"pingAssets":true/);
  const off = await fetch(base + '/ping-assets/local', { method: 'POST', headers: { origin: base, 'content-type': 'application/json' }, body: '{"enabled":false}' });
  assert.equal((await off.json() as any).pingAssets, false);
  assert.equal((await fetch(base + '/ping-assets/push.png')).status, 404);

  if (process.env.PING_EVIDENCE) {
    writeFileSync(path.join(process.env.PING_EVIDENCE, 'local-extraction.json'), JSON.stringify({ source: 'synthetic local WAD; fixture WEM decoder; real Python texture/bank extraction and ffmpeg', files: LOCAL_ASSET_FILES, state: await assets.state(), texture: result.trim(), reusedCache: true, httpAsset: 200, pageFlag: true, disabledAsset: 404 }, null, 2));
  }
});
