import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { Auth } from '../src/server/auth.js';
import { requestHandler } from '../src/server/http/router.js';
import { routes } from '../src/server/http/routes/index.js';
import { lanRequest } from '../src/server/lan-visitor/http.js';
import { channelOf } from '../src/server/buli-voice/channel.js';
import type { Ctx } from '../src/server/office/context.js';
import type { Accounts } from '../src/server/accounts.js';
import { NO_FEATURES } from '../src/shared/features.js';

const endpoint = '/api/pets/buli/live';

test('only the boss gets a Gemini Live token, only once Buli is woken, and the key never leaves the server', async t => {
  const auth = new Auth(randomBytes(32), randomBytes(16), 'secret', {} as Accounts);
  let summons = 0;
  const client: Record<string, unknown> & { peer: Record<string, unknown> } = { id: 'owner', localObserver: true, peer: { floor: 'floor', x: 0, y: 0, z: 0, rotY: 0 } };
  const floor = { id: 'floor', plan: { shape: 0 }, dog: { direct() { summons++; return true; }, here: () => [0, 0], view: () => ({}) } };
  const ctx = { cfg: { source: 'herdr', host: '127.0.0.1', port: 0 }, auth, clients: new Map([['owner', client]]), floorOf: () => floor, features: NO_FEATURES } as unknown as Ctx;
  // Google is never reached from a test: every call to it is recorded and answered here.
  const google: { url: string; init: RequestInit }[] = [];
  let googleStatus = 200;
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (!url.includes('googleapis.com')) return realFetch(input, init);
    google.push({ url, init: init ?? {} });
    return new Response(JSON.stringify(googleStatus === 200 ? { name: 'auth_tokens/one-use' } : { error: {} }), { status: googleStatus });
  }) as typeof fetch;
  const oldKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  const server = http.createServer(requestHandler(ctx, routes));
  server.listen(0, '127.0.0.1'); await new Promise<void>(r => server.once('listening', r));
  ctx.cfg.port = (server.address() as import('node:net').AddressInfo).port;
  const cookie = auth.cookie({ headers: { host: `127.0.0.1:${ctx.cfg.port}` } } as http.IncomingMessage, auth.issue(), false).split(';')[0];
  const ask = (body: unknown, headers = {}) => realFetch(`http://127.0.0.1:${ctx.cfg.port}` + endpoint, { method: 'POST', headers: { cookie, 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  t.after(async () => {
    globalThis.fetch = realFetch;
    if (oldKey === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = oldKey;
    await new Promise<void>(r => server.close(() => r()));
  });
  const token = { action: 'token', peer: 'owner' };
  const come = { action: 'come', peer: 'owner' };

  const unset = await ask(token);
  assert.equal(unset.status, 200, 'no key is not a server error');
  assert.deepEqual(await unset.json(), { ready: false, configured: false });

  process.env.GEMINI_API_KEY = 'test-key-never-sent-to-pages';
  const ch = channelOf(ctx);
  Object.assign(ch, { peer: 'owner', floor: 'floor', expires: Date.now() + 30_000, activeUntil: Date.now() + 15_000 });
  for (const body of [token, come]) {
    assert.equal((await ask(body, { 'x-forwarded-for': '192.168.1.8' })).status, 403);
    assert.equal((await ask(body, { origin: 'https://evil.test' })).status, 403);
  }
  const lan = http.createServer(lanRequest(ctx)); lan.listen(0, '127.0.0.1'); await new Promise<void>(r => lan.once('listening', r));
  try {
    for (const body of [token, come]) assert.equal((await realFetch(`http://127.0.0.1:${(lan.address() as import('node:net').AddressInfo).port}` + endpoint, { method: 'POST', body: JSON.stringify(body) })).status, 403);
  } finally { await new Promise<void>(r => lan.close(() => r())); }
  for (const who of [{ lanVisitor: true }, { peer: { ...client.peer, visitor: true } }, { localObserver: false }]) {
    const saved = { lanVisitor: client.lanVisitor, peer: client.peer, localObserver: client.localObserver };
    Object.assign(client, who);
    assert.equal((await ask(token)).status, 403, JSON.stringify(who));
    assert.equal((await ask(come)).status, 403, JSON.stringify(who));
    Object.assign(client, saved);
  }
  assert.equal(google.length, 0, 'nobody but the boss makes the office ask Google');
  assert.equal(summons, 0);

  // Before 「不理」 is heard the room is not sent anywhere, so there is no session to open.
  ch.activeUntil = 0;
  assert.equal((await ask(token)).status, 409);
  assert.equal((await ask(come)).status, 409);
  assert.equal(google.length, 0);

  ch.activeUntil = Date.now() + 15_000;
  const minted = await ask(token);
  assert.equal(minted.status, 200);
  const text = await minted.text();
  assert.deepEqual(JSON.parse(text), { ready: true, token: 'auth_tokens/one-use' });
  assert.ok(!text.includes('test-key'), 'the key itself stays on the server');
  assert.equal(google.length, 1);
  assert.equal(new Headers(google[0].init.headers).get('x-goog-api-key'), 'test-key-never-sent-to-pages');
  const sent = JSON.parse(String(google[0].init.body));
  assert.equal(sent.uses, 1);
  // What the page may open is locked in the token: the model, and running to the boss as its one action.
  assert.equal(sent.bidiGenerateContentSetup.model, 'models/gemini-3.8-live');
  assert.deepEqual(sent.bidiGenerateContentSetup.generationConfig.responseModalities, ['AUDIO']);
  assert.deepEqual(sent.bidiGenerateContentSetup.tools[0].functionDeclarations.map((f: { name: string }) => f.name), ['run_to_boss']);

  googleStatus = 500;
  const failed = await ask(token);
  assert.equal(failed.status, 502);
  assert.deepEqual(await failed.json(), { ready: false });

  const ran = await ask(come);
  assert.equal(ran.status, 200);
  assert.deepEqual(await ran.json(), { came: true });
  assert.equal(summons, 1, 'it runs over through the same order as a spoken call');
});
