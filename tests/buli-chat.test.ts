import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { Auth } from '../src/server/auth.js';
import { requestHandler } from '../src/server/http/router.js';
import { routes } from '../src/server/http/routes/index.js';
import { lanRequest } from '../src/server/lan-visitor/http.js';
import type { Ctx } from '../src/server/office/context.js';
import type { Accounts } from '../src/server/accounts.js';
import { NO_FEATURES } from '../src/shared/features.js';

const asleep = { reply: '呼……呼……（不理翻了个身，没理你）', asleep: true };
const endpoint = '/api/pets/buli/chat';

test('Buli HTTP entrance isolates LAN visitors and turns failed CLI calls into sleep', async (t) => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'buli-http-'));
  const marker = path.join(home, 'started');
  const fake = path.join(home, 'claude');
  writeFileSync(fake, `#!/bin/sh\nprintf started >> '${marker}'\nexit 7\n`);
  chmodSync(fake, 0o700);
  const previous = process.env.AGENT_OFFICE_BULI_CLAUDE, haiku = process.env.AGENT_OFFICE_HAIKU;
  process.env.AGENT_OFFICE_BULI_CLAUDE = fake;
  process.env.AGENT_OFFICE_HAIKU = 'on';
  t.after(() => {
    if (previous === undefined) delete process.env.AGENT_OFFICE_BULI_CLAUDE;
    else process.env.AGENT_OFFICE_BULI_CLAUDE = previous;
    if (haiku === undefined) delete process.env.AGENT_OFFICE_HAIKU;
    else process.env.AGENT_OFFICE_HAIKU = haiku;
    rmSync(home, { recursive: true, force: true });
  });
  const auth = new Auth(randomBytes(32), randomBytes(16), 'secret', {} as Accounts);
  const ctx = { cfg: { source: 'herdr', host: '127.0.0.1', port: 0 }, auth, clients: new Map(), features: NO_FEATURES } as unknown as Ctx;
  const handler = requestHandler(ctx, [
    ...routes.filter(r => r.path === endpoint),
    { auth: 'session', prefix: '/', handle: (_ctx, { res }) => res.writeHead(404).end('{}') },
  ]);
  const server = http.createServer(handler);
  server.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  ctx.cfg.port = (server.address() as import('node:net').AddressInfo).port;
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())));
  const base = `http://127.0.0.1:${ctx.cfg.port}`;
  const cookie = auth.cookie({ headers: { host: `127.0.0.1:${ctx.cfg.port}` } } as http.IncomingMessage, auth.issue(), false).split(';')[0];
  const ask = async (headers = {}, body: unknown = { text: '不理，过来摸摸头' }) => {
    const response = await fetch(base + endpoint, { method: 'POST', headers: { cookie, 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
    assert.equal(response.status, 200);
    return response.json();
  };
  await t.test('forwarded visitor with an owner cookie cannot start a program', async () => {
    assert.deepEqual(await ask({ 'x-forwarded-for': '192.168.1.8' }), asleep);
    assert.equal(existsSync(marker), false);
  });
  await t.test('the separate LAN listener sleeps without starting a program', async () => {
    const lan = http.createServer(lanRequest(ctx));
    lan.listen(0, '127.0.0.1');
    await new Promise<void>(resolve => lan.once('listening', resolve));
    try {
      const response = await fetch(`http://127.0.0.1:${(lan.address() as import('node:net').AddressInfo).port}${endpoint}`, { method: 'POST', body: '{}' });
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), asleep);
      assert.equal(existsSync(marker), false);
    } finally { await new Promise<void>(resolve => lan.close(() => resolve())); }
  });
  await t.test('a real executable exits nonzero and the owner receives the sleep line', async () => {
    assert.deepEqual(await ask(), asleep);
    assert.equal(existsSync(marker), true, 'the permitted owner reached the failing executable');
  });
  await t.test('owner receives a reply, history is capped, tools stay off and a concurrent request sleeps', async () => {
    const captured = path.join(home, 'input.json');
    const args = path.join(home, 'args.json');
    writeFileSync(fake, `#!${process.execPath}
const fs = require('node:fs');
fs.writeFileSync(${JSON.stringify(args)}, JSON.stringify(process.argv.slice(2)));
let input = ''; process.stdin.on('data', d => input += d);
process.stdin.on('end', () => {
 fs.writeFileSync(${JSON.stringify(captured)}, input);
 setTimeout(() => console.log(JSON.stringify({ result: '再摸摸嘛，脑袋给你。' })), 300);
});
`);
    const long = '摸🐶'.repeat(150);
    const first = ask({}, { text: long, history: Array.from({ length: 9 }, (_, i) => ({ from: i % 2 ? 'buli' : 'me', text: String(i) + long })) });
    const deadline = Date.now() + 3000;
    while (!existsSync(captured) && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(existsSync(captured), true);
    assert.deepEqual(await ask(), asleep);
    assert.deepEqual(await first, { reply: '再摸摸嘛，脑袋给你。', asleep: false });
    const input = JSON.parse(readFileSync(captured, 'utf8'));
    assert.equal(Array.from(input.text).length, 200);
    assert.equal(input.history.length, 6);
    assert.equal(input.history[0].text[0], '3');
    for (const item of input.history) assert.equal(Array.from(item.text).length, 200);
    const argv: string[] = JSON.parse(readFileSync(args, 'utf8'));
    for (const flag of ['--tools', '--setting-sources']) assert.equal(argv[argv.indexOf(flag) + 1], '');
    for (const flag of ['--strict-mcp-config', '--disable-slash-commands', '--no-session-persistence', '--no-chrome']) assert.ok(argv.includes(flag));
    assert.equal(argv[argv.indexOf('--mcp-config') + 1], '{"mcpServers":{}}');
    assert.equal(argv[argv.indexOf('--model') + 1], 'claude-haiku-5-5');
    assert.equal(argv[argv.indexOf('--effort') + 1], 'low');
    assert.match(argv[argv.indexOf('--system-prompt') + 1], /撒娇/);
  });
  await t.test('formatted and overlong replies become a single plain bubble line', async () => {
    const cases = [
      {
        raw: '# *蹭蹭手心*\n\n  **[老板](https://example.test)**再摸一下嘛。\n你忙的时候我会乖乖等你，回来记得先抱抱不理呀。\n' + '还想黏着你'.repeat(20) + '！',
        expected: '（蹭蹭手心） 老板再摸一下嘛。 你忙的时候我会乖乖等你，回来记得先抱抱不理呀。',
      },
      { raw: '## *蹭蹭你的手心*\r\n\t **再摸一下嘛**。', expected: '（蹭蹭你的手心） 再摸一下嘛。' },
      { raw: '🐶'.repeat(70), expected: '🐶'.repeat(60) + '……' },
      { raw: '  # ** ` ~ \n ', expected: undefined },
    ];
    for (const { raw, expected } of cases) {
      writeFileSync(fake, `#!${process.execPath}\nconsole.log(JSON.stringify({ result: ${JSON.stringify(raw)} }));\n`);
      const response = await ask();
      assert.deepEqual(response, expected === undefined ? asleep : { reply: expected, asleep: false });
      assert.doesNotMatch(response.reply, /[*#`~\r\n]/);
    }
  });
  await t.test('empty output and a quota error both sleep', async () => {
    for (const output of ['', JSON.stringify({ is_error: true, result: 'quota exhausted' })]) {
      writeFileSync(fake, `#!${process.execPath}\nprocess.stdout.write(${JSON.stringify(output)});\n`);
      assert.deepEqual(await ask(), asleep);
    }
  });
  await t.test('a hung executable is killed at 20 seconds and releases the call slot', async () => {
    const pidFile = path.join(home, 'pid');
    writeFileSync(fake, `#!${process.execPath}\nrequire('node:fs').writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); setInterval(() => {}, 1000);\n`);
    const started = Date.now();
    assert.deepEqual(await ask(), asleep);
    assert.ok(Date.now() - started >= 20_000);
    assert.ok(Date.now() - started < 25_000);
    assert.throws(() => process.kill(Number(readFileSync(pidFile, 'utf8')), 0), { code: 'ESRCH' });
    writeFileSync(fake, `#!${process.execPath}\nconsole.log(JSON.stringify({ result: '睡醒啦，想你。' }));\n`);
    assert.deepEqual(await ask(), { reply: '睡醒啦，想你。', asleep: false });
  });

});
