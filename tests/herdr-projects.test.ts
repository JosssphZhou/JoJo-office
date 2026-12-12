import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import WebSocket from 'ws';
import { DESK_BY_ID, deskSeat } from '../src/shared/layout.js';
import path from 'node:path';
import { loadConfig } from '../src/server/config.js';
import { startServer } from '../src/server/server.js';
import type { HerdrAgent } from '../src/server/herdr/mapping.js';

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, stdio: 'pipe' });

test('panes in two real linked worktrees share one project floor, even across workspaces', async t => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'office-projects-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const repo = path.join(home, 'repo'); mkdirSync(repo);
  git(repo, 'init'); git(repo, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--allow-empty', '-m', 'fixture');
  const a = path.join(home, 'worktrees/one'); const b = path.join(home, 'worktrees/two');
  git(repo, 'worktree', 'add', '-b', 'one', a); git(repo, 'worktree', 'add', '-b', 'two', b);
  const cfg = loadConfig(['--home', path.join(home, 'state'), '--port', String(await new Promise<number>(resolve => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const port = (s.address() as net.AddressInfo).port; s.close(() => resolve(port)); }); }))]); cfg.source = 'herdr';
  let agents: HerdrAgent[] = [
    { pane_id: 'w1:p1', workspace_id: 'w1', name: 'first', cwd: a, tab_id: 'w1:t1' },
    { pane_id: 'w2:p1', workspace_id: 'w2', name: 'second', cwd: b },
  ];
  const projectsFile = path.join(home, 'projects.toml');
  let spaces = [{ workspace_id: 'w1', label: 'Task one' }, { workspace_id: 'w2', label: 'Task two' }];
  let failed = false;
  const office = await startServer(cfg, { publicDir: path.join(home, 'public'), herdr: { pollMs: 100_000, projectsFile, eventsFile: path.join(home, 'none'), run: async args => {
    if (args[0] === 'agent') return failed ? '{"error":"offline"}' : JSON.stringify({ result: { agents } });
    if (args[0] === 'workspace') return JSON.stringify({ result: { workspaces: spaces } });
    if (args[0] === 'tab') return JSON.stringify({ result: { tabs: [{ tab_id: 'w1:t1', label: '回归验证' }] } });
    return 'fixture pane output';
  } } });
  t.after(() => office.shutdown());
  assert.deepEqual(office.floors().map(f => [f.def.name, office.herdr.workers(f).length]), [['大厅', 0], ['repo', 2]]);
  const floor = office.floors().find(f => f.def.name === 'repo')!;
  assert.equal(new Set(office.herdr.workers(floor).map(w => w.deskId)).size, 2);
  const firstId = office.herdr.workers(floor)[0].id;
  assert.deepEqual(await office.herdr.card(firstId), { workerId: firstId, origName: 'first', workspace: 'Task one', tab: '回归验证', lines: ['fixture pane output'] });

  // Read-only entry points receive live changes without reconnecting the browser.
  const base = `http://127.0.0.1:${cfg.port}`;
  const ws = new WebSocket(base.replace('http', 'ws') + '/ws', { origin: base });
  const inbox: any[] = []; ws.on('message', raw => inbox.push(JSON.parse(raw.toString())));
  t.after(() => ws.terminate());
  const until = async (fn: () => boolean) => {
    const end = Date.now() + 4000;
    while (!fn() && Date.now() < end) await new Promise(r => setTimeout(r, 10));
    assert.ok(fn(), 'expected live WebSocket update within four seconds');
  };
  await until(() => inbox.some(m => m.t === 'welcome'));
  ws.send(JSON.stringify({ t: 'floor.go', floor: floor.id }));
  await until(() => inbox.some(m => m.t === 'floor.enter' && m.floor === floor.id));

  agents[0].foreground_cwd = home;
  await office.herdr.refresh();
  assert.deepEqual(office.floors().filter(f => f.id !== 'herdr-all').map(f => [f.def.name, office.herdr.workers(f).length]).sort(), [['repo', 1], ['其他', 1]].sort());
  await until(() => inbox.some(m => m.t === 'worker.remove' && m.workerId === firstId));
  await until(() => inbox.some(m => m.t === 'floors' && m.floors.length === 3));

  // New task workspaces do not create more floors. Closing the final project pane retires its floor.
  spaces.push({ workspace_id: 'w3', label: 'Another task' });
  agents.push({ pane_id: 'w3:p1', workspace_id: 'w3', name: 'third', cwd: a });
  await office.herdr.refresh();
  assert.equal(office.floors().length, 3);
  assert.equal(office.herdr.workers(floor).length, 2);
  agents = agents.slice(0, 1); spaces = spaces.slice(0, 1);
  await office.herdr.refresh();
  assert.deepEqual(office.floors().map(f => f.def.name), ['大厅', '其他']);
  await until(() => inbox.some(m => m.t === 'floor.enter' && m.floor === 'herdr-all'));

  failed = true; await office.herdr.refresh();
  assert.equal(office.floors().length, 2, 'an unavailable source does not empty the office');
  assert.equal(office.herdr.workers(office.floors()[1]).length, 1);
  await until(() => inbox.some(m => m.t === 'toast' && m.text.includes('暂时不可用')));
  failed = false;

  writeFileSync(projectsFile, `[projects.example]\nname = "示例项目"\nrepo = ${JSON.stringify(repo)}\nother_repos = []\n`);
  agents = Array.from({ length: 40 }, (_, i) => ({ pane_id: `w1:p${i}`, workspace_id: 'w1', name: `person-${i}`, cwd: i % 2 ? a : b }));
  await office.herdr.refresh();
  const project = office.floors().find(f => f.def.name === '示例项目')!;
  const desks = office.herdr.workers(project).map(w => w.deskId);
  assert.equal(desks.length, 40);
  assert.equal(new Set(desks).size, 40, 'everyone has a distinct seat at the long tables, beyond what one table seats');
  assert.ok(desks.every(id => id && DESK_BY_ID.has(id)));
  assert.equal(project.plan.wing, 0, 'a project floor never builds out the back office');
  assert.deepEqual(project.plan.state().table, { sides: 40, head: false });
  const positions = desks.map(id => deskSeat(DESK_BY_ID.get(id)!));
  for (let i = 0; i < positions.length; i++) for (let j = i + 1; j < positions.length; j++) {
    assert.ok(Math.hypot(positions[i].x - positions[j].x, positions[i].z - positions[j].z) > 1.4, 'employees do not overlap');
  }
  // Keep the two people at the far end of the second table: they close up into one short table.
  agents = agents.slice(-2);
  await office.herdr.refresh();
  assert.deepEqual(project.plan.state().table, { sides: 2, head: false });
  assert.deepEqual(office.herdr.workers(project).map(w => w.deskId).sort(), ['table-1-n-0', 'table-1-s-0']);
  assert.equal(office.floors().length, 2);
  const companion = path.join(home, 'companion'); mkdirSync(companion); git(companion, 'init');
  writeFileSync(projectsFile, `[projects.example]\nname = "示例项目"\nrepo = ${JSON.stringify(repo)}\nother_repos = [${JSON.stringify(companion)}]\n`);
  agents.push({ pane_id: 'w2:p99', workspace_id: 'w2', name: 'companion', cwd: companion });
  await office.herdr.refresh();
  assert.equal(office.floors().length, 2, 'configured companion repositories belong to the same project');
  assert.equal(office.herdr.workers(project).length, 3);
  writeFileSync(projectsFile, `[projects.example]\nname = "示例项目"\nrepo = ${JSON.stringify(repo)}\nother_repos = []\n`);
  await office.herdr.refresh();
  assert.deepEqual(office.floors().map(f => f.def.name), ['大厅', '示例项目', 'companion'], 'more people are closer to the lobby');
  agents = [agents[0], agents[2]];
  await new Promise(r => setTimeout(r, 10));
  agents[1].agent_status = 'working';
  await office.herdr.refresh();
  assert.deepEqual(office.floors().map(f => f.def.name), ['大厅', 'companion', '示例项目'], 'equally sized projects use latest observed activity');
  agents.push({ pane_id: 'w1:p-main', workspace_id: 'w1', cwd: repo });
  await office.herdr.refresh();
  assert.equal(office.herdr.workers(office.floors().find(f => f.def.name === '其他')!)[0].name, '主对话');
  agents = [];
  await office.herdr.refresh();
  assert.deepEqual(office.floors().map(f => f.def.name), ['大厅']);
});

test('a pane with no agent name sits on 其他, never in the lobby: the main conversation and a temporary chat alike', async t => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'office-unnamed-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const repo = path.join(home, 'repo'); mkdirSync(repo); git(repo, 'init');
  const cfg = loadConfig(['--home', path.join(home, 'state'), '--port', String(await new Promise<number>(resolve => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const port = (s.address() as net.AddressInfo).port; s.close(() => resolve(port)); }); }))]); cfg.source = 'herdr';
  const agents: HerdrAgent[] = [
    { pane_id: 'w1:p1', workspace_id: 'w1', name: 'dev', agent: 'codex', cwd: repo },
    // The main conversation and a temporary chat: no agent name, even in the project's own folder.
    { pane_id: 'w1:p2', workspace_id: 'w1', tab_id: 'w1:t2', agent: 'claude', cwd: repo },
    { pane_id: 'w2:p1', workspace_id: 'w2', tab_id: 'w2:t1', agent: 'codex', cwd: home },
  ];
  const office = await startServer(cfg, { publicDir: path.join(home, 'public'), herdr: { pollMs: 100_000, projectsFile: path.join(home, 'none.toml'), eventsFile: path.join(home, 'none'), owl: { enabled: false }, run: async args => {
    if (args[0] === 'agent') return JSON.stringify({ result: { agents } });
    if (args[0] === 'workspace') return JSON.stringify({ result: { workspaces: [{ workspace_id: 'w1', label: '主控' }, { workspace_id: 'w2', label: '临时' }] } });
    if (args[0] === 'tab') return JSON.stringify({ result: { tabs: [{ tab_id: 'w1:t2', label: '主对话' }, { tab_id: 'w2:t1', label: '查个问题' }] } });
    return 'fixture pane output';
  } } });
  t.after(() => office.shutdown());
  const seated = () => Object.fromEntries(office.floors().map(f => [f.def.name, office.herdr.workers(f).map(w => w.name).sort()]));
  assert.deepEqual(seated(), { 大厅: [], repo: ['dev'], 其他: ['主对话', '查个问题'].sort() });
  // A table for nobody, not the desks: the lobby's desks and the rugs under them stay put away, and the dice table (shared/dice.ts), the capsule machine (shared/gacha.ts), the photo booth (shared/photo-booth.ts) and the boss's corner (shared/boss-corner.ts) stand there.
  assert.deepEqual(office.floors().find(f => f.id === 'herdr-all')!.plan.state().table, { sides: 0, head: false, dice: true, gacha: true, photo: true, bossCorner: true });
});
