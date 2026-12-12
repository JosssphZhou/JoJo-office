// The letter slot on the dispatcher machine (shared/mailbox.ts): the office's way to write to the main
// conversation. Through the real server and herdr source, with herdr itself faked: a letter from a page of
// this office is typed into the main conversation's pane after 来自办公室： and Return is pressed, and the
// owl flies down to fetch it. Every other way in types nothing anywhere: another site, another machine,
// a GET, a page without Origin or JSON, the slot turned off, and no main conversation to be told apart.
// The visitor office's own process is tried in visitor-security.test.ts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import { loadConfig } from '../src/server/config.js';
import { startServer } from '../src/server/server.js';
import type { HerdrAgent } from '../src/server/herdr/mapping.js';
import { observerRequest } from '../src/server/herdr/policy.js';
import type { Ctx } from '../src/server/office/context.js';
import { fromOfficePage } from '../src/server/http/routes/mailbox.js';
import { postLetter } from '../src/server/herdr/mailbox.js';
import { NO_FEATURES, type OfficeFeatures } from '../src/shared/features.js';
import { MAILBOX_PATH, MAX_LETTER } from '../src/shared/mailbox.js';

const freePort = () => new Promise<number>((resolve) => {
  const s = net.createServer();
  s.listen(0, '127.0.0.1', () => { const port = (s.address() as net.AddressInfo).port; s.close(() => resolve(port)); });
});

const ON: OfficeFeatures = { ...NO_FEATURES, owl: true, mailbox: true };
const MAIN: HerdrAgent = { pane_id: 'w1:pM', workspace_id: 'w1', tab_id: 'w1:tM', agent: 'claude', agent_status: 'idle' };

/** The real office on herdr, with herdr answering from `agents` and every command that changes something recorded. */
async function office(t: test.TestContext, o: { agents?: HerdrAgent[]; features?: OfficeFeatures; mainTab?: boolean; source?: 'herdr' | 'native'; takes?: boolean; unreadable?: boolean; fail?: string; delay?: boolean } = {}) {
  const home = mkdtempSync(path.join(os.tmpdir(), 'office-mailbox-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const repo = path.join(home, 'repo');
  mkdirSync(repo);
  execFileSync('git', ['init', '-q', repo]);
  const book = path.join(home, 'book.json');
  writeFileSync(book, '{}');
  const agents = (o.agents ?? [MAIN, { pane_id: 'w2:p1', workspace_id: 'w2', name: 'button-alpha', agent: 'codex', agent_status: 'working' }]).map((a) => ({ ...a, cwd: repo }));
  const acts: string[][] = [];
  let seq = 0;
  let typed = '';
  const tabs = o.mainTab === false ? [] : [{ tab_id: 'w1:tM', label: '主对话' }];
  const faults = { list: false, tabs: false };
  const cfg = loadConfig(['--home', path.join(home, 'state'), '--port', String(await freePort())]);
  cfg.source = o.source ?? 'herdr';
  const features = o.features ?? ON;
  const server = await startServer(cfg, {
    publicDir: path.join(home, 'public'),
    features,
    herdr: {
      pollMs: 100_000,
      projectsFile: path.join(home, 'none.toml'),
      eventsFile: path.join(home, 'none.jsonl'),
      details: { book, roots: [path.join(home, 'handoffs')], session: async () => undefined },
      owl: { enabled: features.owl, book },
      sleep: async () => { if (o.delay) await new Promise(r => setTimeout(r, 15)); },
      act: async (args) => {
        acts.push(args);
        // The main conversation takes what was typed once Return is pressed.
        if (args[1] === o.fail) return { ok: false, out: '' };
        if (args[1] === 'send-text') typed = args[3];
        if (args[1] === 'send-keys' && o.takes !== false) { seq++; typed = ''; }
        return { ok: true, out: '' };
      },
      run: async (args) => {
        if (args[0] === 'agent' && args[1] === 'list') return faults.list ? '' : JSON.stringify({ result: { agents } });
        if (args[0] === 'agent' && args[1] === 'get') return o.unreadable ? '' : JSON.stringify({ result: { agent: { agent_status: 'idle', state_change_seq: seq } } });
        if (args[0] === 'workspace') return JSON.stringify({ result: { workspaces: [{ workspace_id: 'w1', label: 'main' }, { workspace_id: 'w2', label: 'A' }] } });
        if (args[0] === 'tab') return faults.tabs ? '' : JSON.stringify({ result: { tabs } });
        if (args[0] === 'pane' && args[1] === 'read') return typed;
        return '';
      },
    },
  });
  t.after(() => server.shutdown());
  const base = `http://127.0.0.1:${cfg.port}`;
  const post = (body: unknown, headers: Record<string, string> = { origin: base, 'content-type': 'application/json' }, method = 'POST') =>
    fetch(base + MAILBOX_PATH, { method, headers, ...(method === 'POST' ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}) });
  return { server, base, acts, post, agents, tabs, faults, cfg };
}

test('a letter from a page of this office is typed into the main conversation after 来自办公室：, Return pressed, and the owl fetches it', async (t) => {
  const o = await office(t);
  const ws = new WebSocket(o.base.replace('http', 'ws') + '/ws', { origin: o.base });
  const inbox: any[] = [];
  ws.on('message', (raw) => inbox.push(JSON.parse(raw.toString())));
  t.after(() => ws.terminate());
  await new Promise<void>(resolve => ws.once('open', resolve));
  const lobby = o.server.floors().find((f) => f.id === 'herdr-all')!;
  const res = await o.post({ text: '  帮我看看\n派活机的截图  ', floor: lobby.id });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
  assert.deepEqual(o.acts, [
    ['pane', 'send-text', 'w1:pM', '来自办公室：帮我看看 派活机的截图'],
    ['pane', 'send-keys', 'w1:pM', 'Enter'],
  ]);
  const end = Date.now() + 3000;
  while (!inbox.some((m) => m.t === 'owl' && m.owl?.trip?.errand === 'collect') && Date.now() < end) await new Promise((r) => setTimeout(r, 10));
  const trip = inbox.find((m) => m.t === 'owl' && m.owl?.trip?.errand === 'collect')?.owl.trip;
  assert.equal(trip?.ms, 12000);
  assert.ok(inbox.findIndex(m => m.t === 'mailbox.posted') < inbox.findIndex(m => m.t === 'owl' && m.owl?.trip?.errand === 'collect'));
  assert.deepEqual(trip?.stops, [{ floor: lobby.id }], 'the owl flies to the machine on the floor the letter was posted from');
  const heard = inbox.find((m) => m.t === 'mailbox.posted');
  assert.equal(heard?.floor, lobby.id, 'every page hears the letter went in, and from which floor');
  assert.equal(typeof heard?.at, 'number');
});

test('a floor the office does not have is no place for the owl to go: it fetches the letter from whichever floor you are on', async (t) => {
  const o = await office(t);
  assert.equal((await o.post({ text: 'hi', floor: '../../etc' })).status, 200);
  assert.deepEqual(o.server.herdr.owl()?.trip?.stops, [{ floor: '' }]);
});

test('with no main conversation to be told apart nothing is typed anywhere', async (t) => {
  // Two panes with no agent name and no tab called 主对话: neither is the main conversation.
  const o = await office(t, { mainTab: false, agents: [MAIN, { ...MAIN, pane_id: 'w1:pX', tab_id: 'w1:tX' }, { pane_id: 'w2:p1', workspace_id: 'w2', name: 'button-alpha', agent: 'codex', agent_status: 'working' }] });
  const res = await o.post({ text: '派活' });
  assert.equal(res.status, 409);
  assert.deepEqual(await res.json(), { ok: false, error: 'nomain' });
  assert.deepEqual(o.acts, []);
  assert.equal(o.server.herdr.owl(), null, 'and no owl flies');
});

test('the page cannot choose the pane: a pane id in the letter is ignored', async (t) => {
  const o = await office(t);
  assert.equal((await o.post({ text: 'x', pane: 'w2:p1', paneId: 'w2:p1', workerId: 'button-alpha' })).status, 200);
  assert.ok(o.acts.every((a) => a[2] === 'w1:pM'), JSON.stringify(o.acts));
});

test('another site, a GET, a page without Origin or JSON: refused, nothing typed', async (t) => {
  const o = await office(t);
  const cases: [string, Promise<Response>][] = [
    ['another site', o.post({ text: 'x' }, { origin: 'https://evil.example', 'content-type': 'application/json' })],
    ['another site, by fetch metadata', o.post({ text: 'x' }, { origin: o.base, 'content-type': 'application/json', 'sec-fetch-site': 'cross-site' })],
    ['same site, other origin', o.post({ text: 'x' }, { origin: o.base, 'content-type': 'application/json', 'sec-fetch-site': 'same-site' })],
    ['no Origin', o.post({ text: 'x' }, { 'content-type': 'application/json' })],
    ['a form post', o.post('text=x', { origin: o.base, 'content-type': 'application/x-www-form-urlencoded' })],
    ['plain text', o.post('{"text":"x"}', { origin: o.base, 'content-type': 'text/plain' })],
  ];
  for (const [what, res] of cases) assert.notEqual((await res).status, 200, what);
  // A GET is not the letter slot's: whatever answers it (the page, or nothing), no letter goes.
  const get = await o.post(undefined, { origin: o.base }, 'GET');
  assert.doesNotMatch(await get.text(), /"ok":true/);
  assert.deepEqual(o.acts, []);
});

test('another machine is refused, even with this office as its Origin', (t) => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'office-mailbox-cfg-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const cfg = loadConfig(['--home', home, '--port', '4749', '--host', '127.0.0.1']);
  cfg.source = 'herdr';
  const req = (remote: string, host = '127.0.0.1:4749') =>
    ({ method: 'POST', url: MAILBOX_PATH, headers: { host, origin: `http://${host}`, 'content-type': 'application/json' }, socket: { remoteAddress: remote } }) as unknown as http.IncomingMessage;
  assert.equal(fromOfficePage(req('127.0.0.1'), cfg), true);
  assert.equal(fromOfficePage(req('192.168.1.20'), cfg), false);
  assert.equal(fromOfficePage(req('10.0.0.5'), cfg), false);
  // A name that resolves here but isn't this office (DNS rebinding) is refused too.
  assert.equal(fromOfficePage(req('127.0.0.1', 'attacker.example:4749'), cfg), false);
  // Off the herdr observer there is no letter slot at all.
  cfg.source = 'native';
  assert.equal(fromOfficePage(req('127.0.0.1'), cfg), false);
});

test('empty or too long: refused, nothing typed', async (t) => {
  const o = await office(t);
  assert.equal((await o.post({ text: '   \n ' })).status, 400);
  assert.equal((await o.post({ text: 42 })).status, 400);
  assert.equal((await o.post('not json')).status, 400);
  assert.equal((await o.post({ text: '字'.repeat(MAX_LETTER + 1) })).status, 413);
  assert.deepEqual(o.acts, []);
  // At the limit it goes.
  assert.equal((await o.post({ text: '字'.repeat(MAX_LETTER) })).status, 200);
  assert.equal([...o.acts[0][3]].length, '来自办公室：'.length + MAX_LETTER);
});

test('with the letter slot off (the public default) the path answers nothing and nothing is typed', async (t) => {
  for (const features of [NO_FEATURES, { ...NO_FEATURES, owl: true }]) {
    const o = await office(t, { features });
    const res = await o.post({ text: 'x' });
    assert.equal(res.status, 404, JSON.stringify(features));
    assert.deepEqual(o.acts, []);
  }
});

test('postLetter types nothing without a main conversation, and only ever into the pane it is given', async () => {
  const acts: string[][] = [];
  const host = { read: async () => '', act: async (args: string[]) => (acts.push(args), { ok: true, out: '' }), sleep: async () => {} };
  assert.deepEqual(await postLetter(host, undefined, 'x'), { ok: false, error: 'nomain' });
  assert.deepEqual(acts, []);
  assert.equal((await postLetter(host, 'w9:p9', 'x')).ok, true);
  assert.deepEqual(acts[0], ['pane', 'send-text', 'w9:p9', '来自办公室：x']);
  assert.deepEqual(acts[1], ['pane', 'send-keys', 'w9:p9', 'Enter']);
});


// HTTP-level assertions: errors have the agreed body, and rejected requests have no terminal effects.
for (const [name, headers] of [
  ['external Origin', { origin: 'https://evil.example' }],
  ['missing Origin', { origin: '' }],
  ['cross-site', { 'sec-fetch-site': 'cross-site' }],
  ['same-site', { 'sec-fetch-site': 'same-site' }],
  ['none fetch metadata', { 'sec-fetch-site': 'none' }],
  ['not JSON', { 'content-type': 'text/plain' }],
] as const) test(`${name} answers 403 refused`, async (t) => {
  const o = await office(t);
  const res = await o.post({ text: 'x' }, { origin: o.base, 'content-type': 'application/json', ...headers });
  assert.equal(res.status, 403);
  assert.deepEqual(await res.json(), { ok: false, error: 'refused' });
  assert.deepEqual(o.acts, []);
});

test('the native source refuses the mailbox even without a session cookie', async (t) => {
  const o = await office(t, { source: 'native' });
  const res = await fetch(o.base + MAILBOX_PATH, { method: 'POST', redirect: 'manual', headers: { origin: o.base, 'content-type': 'application/json' }, body: '{"text":"x"}' });
  assert.equal(res.status, 403);
  assert.deepEqual(await res.json(), { ok: false, error: 'refused' });
  assert.deepEqual(o.acts, []);
});

test('unconfirmed replies are honest and Return retries are bounded', async (t) => {
  for (const unreadable of [false, true]) {
    const o = await office(t, { takes: false, unreadable });
    const res = await o.post({ text: '等待确认' });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true, unconfirmed: true });
    assert.deepEqual(o.acts, [
      ['pane', 'send-text', MAIN.pane_id, '来自办公室：等待确认'],
      ...Array.from({ length: unreadable ? 1 : 3 }, () => ['pane', 'send-keys', MAIN.pane_id, 'Enter']),
    ]);
  }
});

for (const fail of ['send-text', 'send-keys']) test(`herdr ${fail} failure answers 502 and sends no posted event`, async (t) => {
  const o = await office(t, { fail });
  const ws = new WebSocket(o.base.replace('http', 'ws') + '/ws', { origin: o.base });
  const inbox: any[] = [];
  ws.on('message', raw => inbox.push(JSON.parse(raw.toString())));
  t.after(() => ws.terminate());
  await new Promise<void>(resolve => ws.once('open', resolve));
  const res = await o.post({ text: '失败' });
  assert.equal(res.status, 502);
  assert.deepEqual(await res.json(), { ok: false, error: 'failed' });
  await new Promise(r => setTimeout(r, 20));
  assert.ok(!inbox.some(m => m.t === 'mailbox.posted'));
  assert.equal(o.server.herdr.owl()?.trip, null);
  assert.deepEqual(o.acts, [
    ['pane', 'send-text', MAIN.pane_id, '来自办公室：失败'],
    ...(fail === 'send-keys' ? [['pane', 'send-keys', MAIN.pane_id, 'Enter']] : []),
  ]);
});

test('invalid JSON and empty values give the agreed 400, without writing', async (t) => {
  const o = await office(t);
  for (const body of ['', 'not json', 'null', '[]', '{}', '{"text":42}', '{"text":""}', { text: ' \n\t\u0000 ' }]) {
    const res = await o.post(body);
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { ok: false, error: 'empty' });
  }
  assert.deepEqual(o.acts, []);
});

test('9024 bytes is accepted; larger fixed and streamed bodies receive 413 without resetting the socket', async (t) => {
  const o = await office(t);
  const makeBody = (n: number) => JSON.stringify({ text: 'x', pad: 'a'.repeat(n - 21) });
  assert.equal(Buffer.byteLength(makeBody(9024)), 9024);
  assert.equal((await o.post(makeBody(9024))).status, 200);
  o.acts.length = 0;
  for (const chunked of [false, true]) {
    const result = await new Promise<{ status: number; body: string }>((resolve, reject) => {
      const body = makeBody(9025);
      const req = http.request(o.base + MAILBOX_PATH, { method: 'POST', headers: { origin: o.base, 'content-type': 'application/json', ...(chunked ? {} : { 'content-length': Buffer.byteLength(body) }) } }, res => {
        let data = ''; res.on('data', b => data += b); res.on('end', () => resolve({ status: res.statusCode!, body: data }));
      });
      req.on('error', reject);
      req.write(body.slice(0, 4500)); req.end(body.slice(4500));
    });
    assert.equal(result.status, 413);
    assert.deepEqual(JSON.parse(result.body), { ok: false, error: 'long' });
  }
  assert.deepEqual(o.acts, []);
});

test('controls and newlines become spaces, with one text write and one Return; Unicode limits count characters', async (t) => {
  const o = await office(t);
  const text = '  第一行\r\n\u0000\u001b\t第二行\u0085\u2028末行  ';
  assert.equal((await o.post({ text }, { origin: o.base, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json; charset=utf-8' })).status, 200);
  assert.deepEqual(o.acts, [['pane', 'send-text', MAIN.pane_id, '来自办公室：第一行 第二行 末行'], ['pane', 'send-keys', MAIN.pane_id, 'Enter']]);
  o.acts.length = 0;
  const tooLong = await o.post({ text: '😀'.repeat(2001) });
  assert.equal(tooLong.status, 413);
  assert.deepEqual(await tooLong.json(), { ok: false, error: 'long' });
  assert.deepEqual(o.acts, []);
  assert.equal((await o.post({ text: '😀'.repeat(2000) })).status, 200);
  assert.equal([...o.acts[0][3]].length, 2006);
});

test('a stale owl cannot choose a pane after main becomes ambiguous or live discovery fails', async (t) => {
  for (const fault of ['ambiguous', 'list', 'tabs']) {
    const o = await office(t);
    if (fault === 'ambiguous') {
      o.tabs.length = 0;
      o.agents.push({ ...o.agents[0], pane_id: 'w1:pX', tab_id: 'w1:tX' });
    } else o.faults[fault as 'list' | 'tabs'] = true;
    const ws = new WebSocket(o.base.replace('http', 'ws') + '/ws', { origin: o.base });
    const inbox: any[] = [];
    ws.on('message', raw => inbox.push(JSON.parse(raw.toString())));
    t.after(() => ws.terminate());
    await new Promise<void>(resolve => ws.once('open', resolve));
    const res = await o.post({ text: '不能误发' });
    assert.equal(res.status, 409, fault);
    assert.deepEqual(await res.json(), { ok: false, error: 'nomain' });
    assert.deepEqual(o.acts, []);
    assert.equal(o.server.herdr.owl()?.trip, null);
    await new Promise(r => setTimeout(r, 20));
    assert.ok(!inbox.some(m => m.t === 'mailbox.posted'));
  }
});

test('concurrent letters cannot mix their text or Return presses', async (t) => {
  const o = await office(t, { delay: true });
  const results = await Promise.all(['信一', '信二'].map(text => o.post({ text })));
  assert.deepEqual(results.map(r => r.status), [200, 200]);
  assert.deepEqual(o.acts.map(a => a[1]), ['send-text', 'send-keys', 'send-text', 'send-keys']);
  assert.ok(o.acts.every(a => a[2] === MAIN.pane_id));
});


test('forged Host and remote connections are refused before routing, regardless of forwarded headers', async (t) => {
  const o = await office(t);
  for (const host of ['attacker.example:' + o.cfg.port, '127.0.0.1:1', 'localhost.evil:' + o.cfg.port]) {
    const result = await new Promise<{ status: number; body: string }>((resolve, reject) => {
      const req = http.request(o.base + MAILBOX_PATH, { method: 'POST', headers: { host, origin: 'http://' + host, 'content-type': 'application/json' } }, res => {
        let body = ''; res.on('data', c => body += c); res.on('end', () => resolve({ status: res.statusCode!, body }));
      });
      req.on('error', reject); req.end('{"text":"x"}');
    });
    assert.equal(result.status, 403);
    assert.deepEqual(JSON.parse(result.body), { error: 'Local observer only' });
  }
  for (const remoteAddress of ['192.168.1.20', '10.0.0.5', '::1', undefined]) {
    const req = { method: 'POST', url: MAILBOX_PATH, headers: { host: new URL(o.base).host, origin: o.base, 'content-type': 'application/json', 'x-forwarded-for': '127.0.0.1', 'x-forwarded-host': new URL(o.base).host }, socket: { remoteAddress } } as unknown as http.IncomingMessage;
    let status = 0, body = '';
    const res = { writeHead(code: number) { status = code; }, end(data: string) { body = data; } } as unknown as http.ServerResponse;
    assert.equal(observerRequest({ cfg: o.cfg, features: ON } as Ctx, req, res), true);
    assert.equal(status, 403);
    assert.deepEqual(JSON.parse(body), { error: 'Local observer only' });
  }
  assert.deepEqual(o.acts, []);
});
