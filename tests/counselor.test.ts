// The counselor's bridge (server/counselor): what the boss says goes into her pane as a prompt, found by
// her agent name; what she says comes back from her transcript, text only; and only the boss's own page
// on this machine, in an office watching herdr, may do either.
import test from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { IncomingMessage } from 'node:http';
import { Counselor, counselorOf } from '../src/server/counselor/index.js';
import { lastTurn } from '../src/server/counselor/transcript.js';
import { counselorAllowed, counselorRoutes } from '../src/server/http/routes/counselor.js';
import { routesFor } from '../src/server/http/routes/index.js';
import { observerRequest } from '../src/server/herdr/policy.js';
import type { DeskHost } from '../src/server/herdr/desk.js';
import type { Ctx } from '../src/server/office/context.js';
import { NO_FEATURES } from '../src/shared/features.js';
import { COUNSELOR_PATH } from '../src/shared/counselor.js';

const row = (o: object) => JSON.stringify(o);
const prompt = (uuid: string, content: unknown) => row({ type: 'user', uuid, message: { role: 'user', content } });
const reply = (uuid: string, content: unknown[]) => row({ type: 'assistant', uuid, message: { role: 'assistant', content } });

test('her last turn is every text block after the last prompt, without thinking, tool calls or their results', () => {
  const lines = [
    prompt('u1', '你好'),
    reply('a1', [{ type: 'thinking', thinking: 'hm' }]),
    reply('a2', [{ type: 'text', text: '你好，我在。' }]),
    prompt('u2', [{ type: 'text', text: '今天\n好累' }]),
    reply('a3', [{ type: 'text', text: '先说说怎么累的？' }, { type: 'tool_use', id: 't', name: 'Read', input: {} }]),
    prompt('u3', [{ type: 'tool_result', tool_use_id: 't', content: 'secret file' }]),
    row({ type: 'user', uuid: 'u4', message: { content: '<command-name>/clear</command-name>' } }),
    reply('a4', [{ type: 'text', text: '慢慢来。' }]),
    row({ type: 'assistant', uuid: 'side', isSidechain: true, message: { content: [{ type: 'text', text: 'subagent' }] } }),
    'not json',
  ];
  assert.deepEqual(lastTurn(lines), { id: 'a4', text: '先说说怎么累的？\n\n慢慢来。', asked: '今天 好累', thinking: false });
  // A prompt she hasn't answered yet: her previous words stay, and she's thinking.
  assert.deepEqual(lastTurn([...lines, prompt('u5', '嗯')]), { id: 'a4', text: '先说说怎么累的？\n\n慢慢来。', asked: '嗯', thinking: true });
  assert.equal(lastTurn([]), null);
});

/** herdr faked: her pane w9:p2 named `lu`, state moving or not, and every command that changes something recorded. */
function fakeHerdr(o: { status?: string; moves?: boolean; sits?: boolean; name?: string; session?: string } = {}) {
  const acts: string[][] = [];
  let seq = 1;
  const host: DeskHost = {
    async read(args) {
      if (args[0] === 'agent' && args[1] === 'list') return JSON.stringify({ result: { agents: [{ pane_id: 'w9:p1' }, { name: o.name ?? 'lu', pane_id: 'w9:p2', agent_status: o.status ?? 'idle', agent_session: { value: o.session } }] } });
      if (args[0] === 'agent' && args[1] === 'get') return JSON.stringify({ result: { agent: { agent_status: 'idle', state_change_seq: seq } } });
      if (args[0] === 'pane' && args[1] === 'read') return o.sits ? '❯ 今天好累' : '❯ ';
      return '';
    },
    async act(args) {
      acts.push(args);
      if (args[1] === 'prompt' && o.moves !== false) seq++;
      return { ok: true, out: '' };
    },
    sleep: async () => {},
  };
  return { host, acts };
}

test('what the boss says is prompted into her pane, found by her agent name, and Return only when it sits in her input', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'counselor-'));
  try {
    const moved = fakeHerdr();
    assert.deepEqual(await new Counselor({ agent: 'lu', transcripts: dir, host: moved.host }).say(' 今天\n好累 '), { ok: true });
    assert.deepEqual(moved.acts, [['agent', 'prompt', 'w9:p2', '今天 好累']]);

    const stuck = fakeHerdr({ moves: false, sits: true });
    assert.deepEqual(await new Counselor({ agent: 'lu', transcripts: dir, host: stuck.host }).say('今天好累'), { ok: true });
    assert.deepEqual(stuck.acts, [['agent', 'prompt', 'w9:p2', '今天好累'], ['pane', 'send-keys', 'w9:p2', 'Enter'], ['pane', 'send-keys', 'w9:p2', 'Enter']]);

    // Blocked on a question, gone, unnamed or empty: nothing is typed anywhere.
    for (const [o, text, error] of [[{ status: 'blocked' }, 'hi', 'busy'], [{ name: 'someone-else' }, 'hi', 'away'], [{}, '  ', 'empty']] as const) {
      const h = fakeHerdr(o);
      assert.deepEqual(await new Counselor({ agent: 'lu', transcripts: dir, host: h.host }).say(text), { ok: false, error });
      assert.deepEqual(h.acts, []);
    }
    const unset = fakeHerdr();
    assert.deepEqual(await new Counselor({ transcripts: dir, host: unset.host }).say('hi'), { ok: false, error: 'unavailable' });
    assert.deepEqual(unset.acts, []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('what she said is read from her session\'s transcript, and a request waiting on it answers once it changes', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'counselor-'));
  try {
    const session = '4884bedc-af03-4901-ac7e-14fef3f4e9cb';
    const file = path.join(dir, `${session}.jsonl`);
    writeFileSync(file, `${prompt('u1', '你好')}\n${reply('a1', [{ type: 'text', text: '你好，我在。' }])}\n`);
    // An older session's file written later is not hers.
    writeFileSync(path.join(dir, 'other.jsonl'), `${reply('x', [{ type: 'text', text: 'not her' }])}\n`);
    const c = new Counselor({ agent: 'lu', transcripts: dir, host: fakeHerdr({ session }).host, pollMs: 10, waitMs: 2000 });
    const first = await c.said(undefined, new AbortController().signal);
    assert.equal(first.text, '你好，我在。');
    assert.equal(first.thinking, false);

    const waiting = c.said(first.key, new AbortController().signal);
    setTimeout(() => appendFileSync(file, `${prompt('u2', '好累')}\n`), 50);
    const thinking = await waiting;
    assert.deepEqual({ text: thinking.text, asked: thinking.asked, thinking: thinking.thinking }, { text: '你好，我在。', asked: '好累', thinking: true });

    const gone = new AbortController();
    const held = c.said(thinking.key, gone.signal);
    gone.abort();
    assert.equal((await held).key, thinking.key);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

/** A request as the route sees it. */
const req = (o: { method?: string; host?: string; remote?: string; origin?: string; type?: string; site?: string; path?: string } = {}) =>
  ({
    method: o.method ?? 'POST',
    url: o.path ?? COUNSELOR_PATH.say,
    socket: { remoteAddress: o.remote ?? '127.0.0.1' },
    headers: { host: o.host ?? '127.0.0.1:4610', ...(o.origin !== undefined ? { origin: o.origin } : {}), ...(o.type ? { 'content-type': o.type } : {}), ...(o.site ? { 'sec-fetch-site': o.site } : {}) },
  }) as unknown as IncomingMessage;

const ctxOf = (o: { on?: boolean; source?: 'herdr' | 'native' } = {}) =>
  ({ features: { ...NO_FEATURES, counselor: o.on ?? true }, cfg: { source: o.source ?? 'herdr', host: '127.0.0.1', port: 4610 }, clients: new Map() }) as unknown as Ctx;

test('startup counselor options belong to one office and leave another office unconfigured', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'counselor-'));
  const previousAgent = process.env.AGENT_OFFICE_COUNSELOR_AGENT;
  const previousTranscripts = process.env.AGENT_OFFICE_COUNSELOR_TRANSCRIPTS;
  delete process.env.AGENT_OFFICE_COUNSELOR_AGENT;
  delete process.env.AGENT_OFFICE_COUNSELOR_TRANSCRIPTS;
  try {
    const injectedCtx = ctxOf();
    const fake = fakeHerdr();
    const injected = counselorOf(injectedCtx, { agent: 'lu', transcripts: dir, host: fake.host });
    assert.equal(counselorOf(injectedCtx), injected);
    assert.deepEqual(await injected.say('验证消息'), { ok: true });
    assert.deepEqual(fake.acts, [['agent', 'prompt', 'w9:p2', '验证消息']]);
    const normal = counselorOf(ctxOf());
    assert.equal(normal.configured, false);
    assert.deepEqual(await normal.say('验证消息'), { ok: false, error: 'unavailable' });
    assert.deepEqual(await normal.said(undefined, new AbortController().signal), { ok: false, error: 'unavailable' });
  } finally {
    if (previousAgent === undefined) delete process.env.AGENT_OFFICE_COUNSELOR_AGENT;
    else process.env.AGENT_OFFICE_COUNSELOR_AGENT = previousAgent;
    if (previousTranscripts === undefined) delete process.env.AGENT_OFFICE_COUNSELOR_TRANSCRIPTS;
    else process.env.AGENT_OFFICE_COUNSELOR_TRANSCRIPTS = previousTranscripts;
    rmSync(dir, { recursive: true, force: true });
  }
});

test('only the boss\'s own page on this machine, in an office watching herdr with her on, reaches her', () => {
  const page = { origin: 'http://127.0.0.1:4610', type: 'application/json', site: 'same-origin' };
  assert.equal(counselorAllowed(ctxOf(), req(page), true), true);
  assert.equal(counselorAllowed(ctxOf(), req({ method: 'GET' }), false), true);
  assert.equal(counselorAllowed(ctxOf({ on: false }), req(page), true), false);
  assert.equal(counselorAllowed(ctxOf({ source: 'native' }), req(page), true), false);
  assert.equal(counselorAllowed(ctxOf(), req({ ...page, remote: '192.168.1.20' }), true), false);
  assert.equal(counselorAllowed(ctxOf(), req({ ...page, host: '192.168.1.5:4610' }), true), false);
  assert.equal(counselorAllowed(ctxOf(), req({ ...page, origin: 'http://evil.example' }), true), false);
  assert.equal(counselorAllowed(ctxOf(), req({ ...page, site: 'cross-site' }), true), false);
  assert.equal(counselorAllowed(ctxOf(), req({ ...page, type: 'text/plain' }), true), false);
  assert.equal(counselorAllowed(ctxOf(), req({ type: 'application/json' }), true), false);

  // The herdr observer lets her POST through only while she's on.
  const sent: number[] = [];
  const res = { writeHead: (s: number) => (sent.push(s), { end() {} }), setHeader() {}, end() {} } as never;
  assert.equal(observerRequest(ctxOf(), req(page), res), false);
  assert.equal(observerRequest(ctxOf({ on: false }), req(page), res), true);
  assert.deepEqual(sent, [403]);

  // Off, her routes aren't there at all.
  assert.ok(routesFor({ ...NO_FEATURES, counselor: true }).includes(counselorRoutes.say));
  assert.ok(!routesFor(NO_FEATURES).includes(counselorRoutes.say));
  assert.ok(!routesFor(NO_FEATURES).includes(counselorRoutes.said));
});
