import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { lanConfig, startLanVisitor } from '../src/server/lan-visitor/index.js';
import { lanAsset } from '../src/server/lan-visitor/http.js';
import { lanOutput } from '../src/server/lan-visitor/output.js';
import type { Client } from '../src/server/office/client.js';
import type { Ctx } from '../src/server/office/context.js';
import type { ServerMsg } from '../src/shared/protocol.js';
import { OFFICE_PROP_MODELS } from '../src/client/world/office-props/assets.js';
import { CAT, MAINE } from '../src/client/features/cat/breeds.js';
import { GACHA_MODELS } from '../src/client/features/gacha/assets.js';

test('LAN receives every away action in welcome, floor entry and updates, without return time or personal fields', () => {
  const c = { lanVisitor: true } as Client;
  const floor = { floor: 'lobby', workers: [], plan: { wing: 0, table: {} } };
  for (const granted of [false, true]) {
    c.terminalsGranted = granted;
    for (const state of ['here', 'out', 'ride', 'smoke', 'idle']) {
      const away = { name: '老板', account: 'PRIVATE_ACCOUNT', path: '/PRIVATE',
        status: { state, since: 1234, until: 9876, source: 'office', futurePrivate: 'PRIVATE_FUTURE' } };
      const expected = { name: '老板', status: { state, since: 1234 } };
      const welcome = { t: 'welcome', ...floor, away, peers: [], floors: [], theme: {}, map: {} };
      for (const message of [welcome, { t: 'floor.enter', ...floor, away, peers: [] }, { t: 'away', ...away }]) {
        const out = lanOutput(c, message as unknown as ServerMsg);
        assert.ok(out, `${message.t} must reach the visitor`);
        assert.deepEqual(out.t === 'away' ? out : (out as { away?: unknown }).away,
          out.t === 'away' ? { t: 'away', ...expected } : expected);
        assert.ok(!JSON.stringify(out).includes('PRIVATE'));
      }
    }
  }
  assert.equal((lanOutput(c, { t: 'floor.enter', ...floor, peers: [] } as unknown as ServerMsg) as { away?: unknown }).away, undefined);
  assert.equal((lanOutput(c, { t: 'floor.enter', ...floor, away: null, peers: [] } as unknown as ServerMsg) as { away?: unknown }).away, undefined);
});

test('LAN is opt-in, rejects invalid/colliding listeners and closes with the original server', async () => {
  assert.equal(lanConfig({}), undefined);
  assert.deepEqual(lanConfig({ AGENT_OFFICE_LAN_VISITOR_PORT: '4611' }), { port: 4611, host: '0.0.0.0' });
  assert.throws(() => lanConfig({ AGENT_OFFICE_LAN_VISITOR_PORT: '4611junk' }));
  const main = http.createServer();
  await new Promise<void>(r => main.listen(0, '127.0.0.1', r));
  const port = (main.address() as AddressInfo).port;
  const ctx = { cfg: { port }, clients: new Map() } as unknown as Ctx;
  let shutdowns = 0;
  let reserved: http.Server | undefined;
  const shutdown = () => { shutdowns++; };
  try {
    assert.equal(await startLanVisitor(ctx, main, shutdown, null), undefined);
    for (const option of [{ port }, { port: 0 }, { port: 65536 }, { port: 1.5 }, { port: 4611, host: 'localhost' }])
      await assert.rejects(startLanVisitor(ctx, main, shutdown, option));
    assert.equal(shutdowns, 5, 'an unusable requested entrance fails office startup');
    reserved = http.createServer();
    await new Promise<void>(r => reserved!.listen(0, '0.0.0.0', r));
    const lanPort = (reserved.address() as AddressInfo).port;
    await assert.rejects(startLanVisitor(ctx, main, shutdown, { port: lanPort }));
    await new Promise<void>(r => reserved!.close(() => r()));
    const lan = await startLanVisitor(ctx, main, shutdown, { port: lanPort });
    assert.equal((main.address() as AddressInfo).address, '127.0.0.1');
    assert.equal((lan!.address() as AddressInfo).address, '0.0.0.0');
    const stopped = new Promise<void>(r => lan!.once('close', r));
    await new Promise<void>(r => main.close(() => r())); await stopped;
    assert.equal(lan!.listening, false);
  } finally { reserved?.close(); main.close(); }
});

test('LAN public views discard task/path/account metadata and future private messages, even after a grant', () => {
  const c = { lanVisitor: true, terminalsGranted: false } as Client;
  const privateWorker = { id: 'dev', name: '阿岩', mainPane: false, kind: 'agent', deskId: 'desk', color: '#fff', status: 'working',
    staff: { taskfile: '/PRIVATE/work' }, title: 'PRIVATE_TITLE', topic: 'PRIVATE_TASK_TOPIC', prompt: 'PRIVATE_PROMPT',
    task: { name: 'PRIVATE_TASK' }, workspace: '/PRIVATE/ws', repo: '/PRIVATE/repo', newPrivateField: 'PRIVATE_FUTURE' };
  const view = { floor: 'lobby', project: { dir: '/PRIVATE' }, workers: [privateWorker, { ...privateWorker, id: 'main', mainPane: true, name: '主对话' }],
    plan: { wing: 0, labels: { desk: 'PRIVATE_LABEL' }, table: { sides: 1, head: false } },
    ball: {}, cars: [], issues: 'PRIVATE', pulls: 'PRIVATE', queue: 'PRIVATE', services: 'PRIVATE', owl: 'PRIVATE',
    cabinet: 'PRIVATE', meeting: 'PRIVATE', decor: 'PRIVATE', jail: 'PRIVATE', whiteboard: 'PRIVATE' };
  const welcome = { t: 'welcome', ...view, you: 'guest', peers: [{ id: 'boss', name: '老板', voice: true, account: 'PRIVATE_ACCOUNT', doing: 'PRIVATE_TOPIC' }],
    floors: [{ id: 'lobby', name: '大厅', dir: '/PRIVATE', addedBy: 'PRIVATE_ACCOUNT' }],
    projectsDir: '/PRIVATE', ice: [{ username: 'PRIVATE', credential: 'PRIVATE' }], chat: ['PRIVATE_HISTORY'],
    me: { admin: true, account: 'PRIVATE_ACCOUNT' }, machine: 'PRIVATE', usage: 'PRIVATE', limits: 'PRIVATE', notify: 'PRIVATE', prompts: 'PRIVATE',
    sky: {}, theme: { pick: 'off', active: null, by: 'PRIVATE_ACCOUNT' }, map: { pick: 'office', custom: ['PRIVATE_PATH'] }, newPrivateField: 'PRIVATE_FUTURE' };
  for (const granted of [false, true]) {
    c.terminalsGranted = granted;
    for (const m of [welcome, { t: 'floor.enter', ...view, peers: [] }, { t: 'worker.update', worker: privateWorker }, { t: 'me', me: welcome.me }]) {
      const out = lanOutput(c, m as unknown as ServerMsg);
      assert.ok(out);
      assert.ok(!JSON.stringify(out).includes('PRIVATE'));
      assert.ok(!JSON.stringify(out).includes('主对话'));
    }
    for (const t of ['future.private', 'owl', 'queue', 'services', 'desk.card', 'mailbox.result', 'dispatcher.state', 'accounts', 'cabinet', 'jukebox', 'voice.signal'])
      assert.equal(lanOutput(c, { t, text: 'PRIVATE' } as unknown as ServerMsg), undefined, t);
    assert.equal(lanOutput(c, { t: 'worker.update', worker: { ...privateWorker, id: 'main', mainPane: true } } as unknown as ServerMsg), undefined);
    assert.equal(lanOutput(c, { t: 'live.frame', workerId: 'main', data: 'PRIVATE' } as ServerMsg), undefined);
  }
  c.terminalsGranted = false;
  assert.equal(lanOutput(c, { t: 'live.frame', workerId: 'dev', data: 'PRIVATE' } as ServerMsg), undefined);
  c.terminalsGranted = true;
  assert.equal(lanOutput(c, { t: 'live.frame', workerId: 'dev', data: 'PERMITTED' } as ServerMsg)?.t, 'live.frame');
});

// The office's furniture (world/office-props/assets.ts) stands in the lobby a LAN visitor walks into. Vite names each
// built file after its model (bookcaseClosedDoors-<hash>.glb), and the LAN door hands out only the names it lists, so
// one left off its list is missing from the visitor's lobby.
test('LAN visitors can download every furniture model the office is built with', () => {
  // The lobby's coin jar's coins (features/gacha) are named for their file too.
  for (const key of [...Object.keys(OFFICE_PROP_MODELS), ...Object.keys(GACHA_MODELS)]) {
    const file = key.replace(/^prop-/, '');
    assert.ok(lanAsset(`/assets/${file}-Ab12_cd-3.glb`), `${file}.glb: a LAN visitor can download it`);
  }
});

// The floor's cat walks about the lobby too: the office's cat and the one before it (?cat=maine).
test('LAN visitors can download the office cat', () => {
  for (const cat of [CAT, MAINE]) assert.ok(lanAsset(`/assets/${cat.model}-Ab12_cd-3.glb`), `${cat.model}.glb: a LAN visitor can download it`);
  assert.equal(lanAsset('/assets/cat-quaternius-Ab12_cd-3.glb'), false, 'not a cat the office has');
});

// Only the published gallery is available on the visitor listener.
test('LAN visitors can download the showcase wall\'s pictures, and only those pictures', () => {
  const dir = path.join(import.meta.dirname, '../src/client/features/showcase-wall/images');
  const pictures = readdirSync(dir).filter((f) => f.endsWith('.webp'));
  assert.ok(pictures.length >= 2);
  for (const f of pictures) assert.ok(lanAsset(`/assets/${f.slice(0, -'.webp'.length)}-Ab12_cd-3.webp`), `${f}: a LAN visitor can download it`);
  assert.equal(lanAsset('/assets/showcase-private-Ab12_cd-3.webp'), false, 'not a picture on the wall');
  assert.equal(lanAsset('/assets/showcase-seesee-Ab12_cd-3.webp'), false, 'retired gallery images stay private');
  assert.equal(lanAsset('/assets/photo-Ab12_cd-3.webp'), false);
});
