import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import WebSocket from 'ws';
import { loadConfig } from '../../src/server/config.js';
import { startServer } from '../../src/server/server.js';
import { NO_FEATURES } from '../../src/shared/features.js';
import type { AwayStatus } from '../../src/shared/away.js';
import type { HerdrAgent } from '../../src/server/herdr/mapping.js';

export async function until(fn: () => boolean) {
  const end = Date.now() + 8000;
  while (!fn()) { assert.ok(Date.now() < end, 'timed out'); await new Promise(r => setTimeout(r, 10)); }
}
const freePort = () => new Promise<number>(resolve => {
  const s = net.createServer();
  s.listen(0, '127.0.0.1', () => { const p = (s.address() as net.AddressInfo).port; s.close(() => resolve(p)); });
});

export async function awayOffice(t: TestContext, options: {
  automationMark?: string; enabled?: boolean; king?: boolean; source?: 'herdr' | 'native'; restore?: AwayStatus; rawFile?: string; owl?: boolean;
  herdr?: NonNullable<Parameters<typeof startServer>[1]>['herdr'];
} = {}) {
  const home = mkdtempSync(path.join(os.tmpdir(), 'away-office-'));
  // The office may still be writing its state as it shuts down: retry rather than fail the test on ENOTEMPTY.
  t.after(() => rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }));
  const repo = path.join(home, 'repo'); mkdirSync(repo); execFileSync('git', ['init', '-q', repo]);
  const book = path.join(home, 'book.json'); writeFileSync(book, '{}');
  const file = path.join(home, 'presence.json');
  if (options.restore) writeFileSync(file, JSON.stringify(options.restore));
  if (options.rawFile !== undefined) writeFileSync(file, options.rawFile);
  const agents: HerdrAgent[] = [{ pane_id: 'w1:p1', workspace_id: 'w1', tab_id: 'w1:t1', agent: 'claude', agent_status: 'idle', cwd: repo }];
  const tabs = [{ tab_id: 'w1:t1', label: '主对话' }];
  const acts: string[][] = [], logs: string[] = [];
  let seq = 0, clock = 1800000000000, idle = 0, reads = 0, schedules = 0, stopped = false, fail = false;
  let tick = async () => {};
  const cfg = loadConfig(['--home', path.join(home, 'state'), '--port', String(await freePort()), '--host', '127.0.0.1', '--password', 'away-test-only']);
  cfg.source = options.source ?? 'herdr';
  const env = { ...(options.automationMark ? { AGENT_OFFICE_AUTOMATION_MARK: path.join(home, options.automationMark) } : {}), ...(options.enabled !== false ? { AGENT_OFFICE_PRESENCE_FILE: file } : {}), ...(options.king !== false ? { AGENT_OFFICE_KING: 'Away Test Boss' } : {}) };
  const server = await startServer(cfg, {
    publicDir: path.join(home, 'public'), features: { ...NO_FEATURES, mailbox: true, owl: options.owl !== false },
    away: { env, now: () => clock, readIdle: async () => { reads++; if (fail) throw Error('test failure'); return idle; },
      every: (fn, ms) => { assert.equal(ms, 10000); schedules++; tick = fn; return () => { stopped = true; }; }, log: line => logs.push(line) },
    herdr: { pollMs: 100000, projectsFile: path.join(home, 'none.toml'), eventsFile: path.join(home, 'none.jsonl'),
      details: { book, roots: [path.join(home, 'handoffs')], session: async () => undefined }, owl: { enabled: options.owl !== false, book },
      sleep: async () => {},
      act: async args => { acts.push(args); if (args[1] === 'send-keys') seq++; return { ok: true, out: '' }; },
      run: async args => {
        if (args[0] === 'agent' && args[1] === 'list') return JSON.stringify({ result: { agents } });
        if (args[0] === 'agent') return JSON.stringify({ result: { agent: { agent_status: 'idle', state_change_seq: seq } } });
        if (args[0] === 'workspace') return JSON.stringify({ result: { workspaces: [{ workspace_id: 'w1', label: '测试' }] } });
        if (args[0] === 'tab') return JSON.stringify({ result: { tabs } });
        return '';
      }, ...options.herdr },
  });
  t.after(() => server.shutdown());
  const base = `http://127.0.0.1:${cfg.port}`;
  async function connect(name = 'Away Test Boss', signed: boolean | string = true) {
    let cookie: string | undefined;
    if (typeof signed === 'string') cookie = signed;
    else if (signed) {
      const key = server.signInLink().split('key=')[1];
      const res = await fetch(base + '/api/link', { method: 'POST', headers: { origin: base, 'content-type': 'application/json' }, body: JSON.stringify({ key }) });
      assert.equal(res.status, 200);
      cookie = res.headers.get('set-cookie')!.split(';')[0];
    }
    const ws = new WebSocket(base.replace('http', 'ws') + '/ws?name=' + encodeURIComponent(name), { origin: base, headers: cookie ? { cookie } : {} });
    const inbox: any[] = [];
    ws.on('message', raw => inbox.push(JSON.parse(raw.toString())));
    t.after(() => ws.terminate());
    await until(() => inbox.some(m => m.t === 'welcome'));
    const send = async (msg: object) => {
      const at = Math.random();
      ws.send(JSON.stringify(msg)); ws.send(JSON.stringify({ t: 'ping', at }));
      await until(() => inbox.some(m => m.t === 'pong' && m.at === at));
    };
    return { ws, inbox, send };
  }
  return { home, file, base, server, cfg, connect, acts, agents, tabs, logs,
    status: () => JSON.parse(readFileSync(file, 'utf8')) as AwayStatus,
    advance: (ms: number) => { clock += ms; }, now: () => clock,
    idle: async (ms: number) => { idle = ms; await tick(); }, failure: (on: boolean) => { fail = on; },
    counts: () => ({ reads, schedules, stopped }) };
}
