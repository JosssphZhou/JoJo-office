// Each project's work boards hang on its own floor (server/workboards/): a floor reads only its project's cards, what
// went live goes to the floor of the repository it went live from, cards with no floor of their own (a project nobody
// is working on, the boss's list) go to 其他, and the lobby, which shows the products instead, gets none.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../src/server/config.js';
import { startServer } from '../src/server/server.js';
import { NO_FEATURES } from '../src/shared/features.js';
import type { WorkBoards } from '../src/shared/workboards.js';

const freePort = () => new Promise<number>((resolve) => {
  const s = net.createServer();
  s.listen(0, '127.0.0.1', () => {
    const port = (s.address() as net.AddressInfo).port;
    s.close(() => resolve(port));
  });
});

test('each floor reads its own project\'s boards, the rest go to 其他, and the lobby gets none', async (t) => {
  const home = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'workboards-floors-')));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const env = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
  const repo = (name: string) => {
    const dir = path.join(home, 'repos', name);
    execFileSync('git', ['init', '-q', dir], { env });
    return dir;
  };
  const alpha = repo('alpha');
  const beta = repo('beta');
  const managers = path.join(home, 'managers');
  const task = (project: string, name: string, status: string) => {
    const dir = path.join(managers, project, '任务', name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, '交回.md'), `状态：${status}\n`);
  };
  task('alpha', '阿尔法进行中', '进行中');
  task('alpha', '阿尔法待决策', '待决策');
  task('beta', '贝塔进行中', '进行中');
  task('gamma', '没有楼层的任务', '进行中');
  writeFileSync(path.join(managers, '老板回来要问.md'), '1. 老板的问题\n');
  execFileSync('git', ['-C', alpha, 'commit', '-q', '--allow-empty', '-m', '新增：阿尔法上线的一件事'], { env });
  const deployed = path.join(home, 'deployed');
  writeFileSync(deployed, execFileSync('git', ['-C', alpha, 'rev-parse', 'HEAD']).toString());
  Object.assign(process.env, { AGENT_OFFICE_TASK_ROOTS: managers, AGENT_OFFICE_DEPLOYED: deployed, AGENT_OFFICE_DEPLOY_REPO: alpha });

  const cfg = loadConfig(['--home', path.join(home, 'state'), '--host', '127.0.0.1', '--port', String(await freePort()), '--password', 'workboards-floors-test-only']);
  cfg.source = 'herdr';
  const publicDir = path.join(home, 'public');
  mkdirSync(publicDir);
  writeFileSync(path.join(publicDir, 'index.html'), '<!doctype html><title>看板测试</title>');
  // A worker on each project floor, and a pane with no name (the main conversation), which herdr puts on 其他.
  const agents = [
    { pane_id: 'w1:p1', workspace_id: 'w1', name: 'a01', agent: 'claude', agent_status: 'working', cwd: alpha },
    { pane_id: 'w1:p2', workspace_id: 'w1', name: 'b01', agent: 'claude', agent_status: 'working', cwd: beta },
    { pane_id: 'w1:p3', workspace_id: 'w1', name: '', agent: 'claude', agent_status: 'idle', cwd: alpha },
  ];
  const server = await startServer(cfg, {
    publicDir,
    features: { ...NO_FEATURES, workBoards: true },
    herdr: { pollMs: 100, projectsFile: path.join(home, 'none.toml'), eventsFile: path.join(home, 'events.jsonl'), details: { book: '', roots: [], session: async () => undefined }, room: { roots: [], book: '', inbox: '' }, owl: { enabled: false, book: '' }, pulls: async () => [], branchOf: async () => undefined, act: async () => ({ ok: false, out: '' }), run: async (args) => JSON.stringify({ result: args[0] === 'agent' ? { agents } : args[0] === 'workspace' ? { workspaces: [{ workspace_id: 'w1', label: '测试' }] } : args[0] === 'tab' ? { tabs: [] } : {} }) },
  });
  t.after(() => server.shutdown());
  const base = `http://127.0.0.1:${cfg.port}`;
  const floorOf = (dir: string) => 'herdr-project-' + createHash('sha256').update(realpathSync(path.join(dir, '.git'))).digest('hex').slice(0, 16);
  const read = async (floor: string) => {
    const res = await fetch(`${base}/workboards?floor=${encodeURIComponent(floor)}`);
    assert.equal(res.status, 200);
    const b = (await res.json()) as WorkBoards;
    return { decisions: b.decisions.map((c) => c.title), doing: b.doing.map((c) => c.title), shipped: b.shipped.map((c) => c.title) };
  };
  // herdr opens the floors on its first polls.
  for (let i = 0; i < 100 && (await read(floorOf(beta))).doing.length === 0; i++) await new Promise((r) => setTimeout(r, 100));

  assert.deepEqual(await read(floorOf(alpha)), { decisions: ['阿尔法待决策'], doing: ['阿尔法进行中'], shipped: ['阿尔法上线的一件事'] });
  assert.deepEqual(await read(floorOf(beta)), { decisions: [], doing: ['贝塔进行中'], shipped: [] });
  assert.deepEqual(await read('herdr-other'), { decisions: ['老板的问题'], doing: ['没有楼层的任务'], shipped: [] });
  assert.deepEqual(await read('herdr-all'), { decisions: [], doing: [], shipped: [] });
});
