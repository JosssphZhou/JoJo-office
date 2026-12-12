import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, utimesSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import WebSocket from 'ws';
import { loadConfig } from '../../src/server/config.js';
import { startServer } from '../../src/server/server.js';
import { NO_FEATURES } from '../../src/shared/features.js';
import type { HerdrAgent } from '../../src/server/herdr/mapping.js';

export async function until(fn: () => boolean) {
  const end = Date.now() + 8000;
  while (!fn()) { assert.ok(Date.now() < end, 'expected boss-queue WebSocket result'); await new Promise(r => setTimeout(r, 10)); }
}
const freePort = () => new Promise<number>(resolve => {
  const s = net.createServer(); s.listen(0, '127.0.0.1', () => {
    const port = (s.address() as net.AddressInfo).port; s.close(() => resolve(port));
  });
});

export async function bossOffice(t: TestContext, options: { enabled?: boolean; native?: boolean; timer?: boolean; empty?: boolean } = {}) {
  const home = mkdtempSync(path.join(os.tmpdir(), 'boss-queue-office-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const roots = path.join(home, 'managers'); mkdirSync(roots);
  const repo = path.join(home, 'project-one'), otherRepo = path.join(home, 'project-two');
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('HERDR_') && !k.startsWith('AGENT_OFFICE_')));
  for (const dir of [repo, otherRepo]) { mkdirSync(dir); execFileSync('git', ['init', '-q', dir], { env }); }
  const projects = path.join(home, 'projects.toml');
  writeFileSync(projects, `[projects.one]\nname = "测试项目"\nrepo = ${JSON.stringify(repo)}\n[projects.two]\nname = "另一项目"\nrepo = ${JSON.stringify(otherRepo)}\n`);
  const handoff = (project: string, task: string, body: string, at?: number) => {
    const dir = path.join(roots, project, '任务', task); mkdirSync(dir, { recursive: true });
    const file = path.join(dir, '交回.md'); writeFileSync(file, body);
    if (at) utimesSync(file, at / 1000, at / 1000);
    return file;
  };
  const body = '状态：待决策\n\n请决定测试项目的交付时间。\n完整交回正文。\n';
  const oldFile = options.empty ? '' : handoff('测试项目', '较早任务', body, 100000);
  const newFile = options.empty ? '' : handoff('另一项目', '较新任务', '状态：待决策\n另一个决定。\n', 200000);
  const book = path.join(home, 'book.json');
  const registration = { pane_id: 'w1:p3', name: 'worker', taskfile: path.join(roots, '测试项目', '任务', '员工任务', '任务书.md'), notify_target: 'w1:p2' };
  writeFileSync(book, JSON.stringify({ worker: registration }));
  const agents: HerdrAgent[] = [
    { pane_id: 'w1:p1', workspace_id: 'w1', tab_id: 'w1:t1', cwd: repo, agent_status: 'blocked' },
    { pane_id: 'w1:p2', workspace_id: 'w1', tab_id: 'w1:t2', name: 'mgr-test', cwd: repo, agent_status: 'working' },
    { pane_id: 'w1:p3', workspace_id: 'w1', name: 'worker', cwd: repo, agent_status: 'blocked' },
    { pane_id: 'w2:p1', workspace_id: 'w2', name: 'other-worker', cwd: otherRepo, agent_status: 'idle' },
  ];
  let tick = async () => {}, schedules = 0, stopped = false;
  const calls: string[][] = [];
  const cfg = loadConfig(['--home', path.join(home, 'state'), '--host', '127.0.0.1', '--port', String(await freePort()), '--password', 'boss-queue-test-only']);
  cfg.source = options.native ? 'native' : 'herdr';
  const publicDir = path.join(home, 'public'); mkdirSync(publicDir); writeFileSync(path.join(publicDir, 'index.html'), '<!doctype html><title>隔离接口测试</title>');
  const office = await startServer(cfg, {
    publicDir, features: { ...NO_FEATURES, owl: true }, away: { env: {} },
    bossQueue: { env: { ...(options.enabled === false ? {} : { AGENT_OFFICE_BOSS_MODE: '1' }), AGENT_OFFICE_KING: '测试老板', AGENT_OFFICE_TASK_ROOTS: roots, AGENT_OFFICE_DISPATCH_BOOK: book },
      ...(options.timer ? {} : { every: (fn: () => Promise<void>, ms: number) => { assert.equal(ms, 2000); tick = fn; schedules++; return () => { stopped = true; }; } }) },
    herdr: { pollMs: 100000, projectsFile: projects, eventsFile: path.join(home, 'events.jsonl'),
      details: { book, roots: [roots], session: async () => undefined }, room: { roots: [], book: '', inbox: '' }, owl: { enabled: true, book },
      pulls: async () => [], branchOf: async () => undefined,
      act: async args => { assert.fail(`unexpected pane write: ${args.join(' ')}`); },
      run: async args => {
        calls.push(args);
        if (args[0] === 'agent') return JSON.stringify({ result: { agents } });
        if (args[0] === 'workspace') return JSON.stringify({ result: { workspaces: [{ workspace_id: 'w1', label: '测试项目' }, { workspace_id: 'w2', label: '另一项目' }] } });
        if (args[0] === 'tab') return JSON.stringify({ result: { tabs: [{ tab_id: 'w1:t1', label: '主对话' }, { tab_id: 'w1:t2', label: '工程经理' }] } });
        return '是否继续？';
      },
    },
  });
  t.after(() => office.shutdown());
  const base = `http://127.0.0.1:${cfg.port}`;
  async function connect(name = '测试老板', signed: boolean | string = false, forwarded = false) {
    let cookie = typeof signed === 'string' ? signed : '';
    if (signed === true) {
      const key = office.signInLink().split('key=')[1];
      const res = await fetch(base + '/api/link', { method: 'POST', headers: { origin: base, 'content-type': 'application/json' }, body: JSON.stringify({ key }) });
      assert.equal(res.status, 200); cookie = res.headers.get('set-cookie')!.split(';')[0];
    }
    const ws = new WebSocket(base.replace('http', 'ws') + '/ws?name=' + encodeURIComponent(name), { origin: base, headers: { ...(cookie ? { cookie } : {}), ...(forwarded ? { 'x-forwarded-for': '192.0.2.1' } : {}) } });
    const inbox: any[] = [];
    ws.on('message', raw => inbox.push(JSON.parse(raw.toString())));
    t.after(() => ws.terminate());
    await until(() => inbox.some(m => m.t === 'welcome'));
    const send = async (msg: object) => {
      const at = Math.random(); ws.send(JSON.stringify(msg)); ws.send(JSON.stringify({ t: 'ping', at }));
      await until(() => inbox.some(m => m.t === 'pong' && m.at === at));
    };
    return { ws, inbox, send, welcome: inbox.find(m => m.t === 'welcome') };
  }
  return { home, roots, book, registration, body, oldFile, newFile, handoff, office, cfg, base, connect, agents, calls,
    poll: () => tick(), schedules: () => schedules, stopped: () => stopped };
}
