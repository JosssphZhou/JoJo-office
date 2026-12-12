import { signedCookie } from './support/visitor-auth.js';
// The owl (server/owl): the main conversation leaves its desk on 其他 for the loft, and flies the
// errands it really runs: a task dispatched, a task returned, a pull request merged, and waiting for
// the boss. Driven through the real herdr source and WebSocket, with herdr, gh and the clock faked.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import { loadConfig } from '../src/server/config.js';
import { startServer } from '../src/server/server.js';
import type { HerdrAgent } from '../src/server/herdr/mapping.js';
import { pickMainPane } from '../src/server/owl/pick.js';
import { NO_FEATURES, featuresFromEnv } from '../src/shared/features.js';

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, stdio: 'pipe' });
const freePort = () => new Promise<number>((resolve) => {
  const s = net.createServer();
  s.listen(0, '127.0.0.1', () => { const port = (s.address() as net.AddressInfo).port; s.close(() => resolve(port)); });
});

async function office(t: test.TestContext, owl: boolean) {
  const home = mkdtempSync(path.join(os.tmpdir(), 'office-owl-'));
  t.after(() => rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  const repo = path.join(home, 'repo');
  mkdirSync(repo);
  git(repo, 'init');
  const roots = path.join(home, 'handoffs');
  const book = path.join(home, 'book.json');
  writeFileSync(book, '{}');
  // gh answers from a file: the first answer is history, a pull request added later is a merge.
  const merged = path.join(home, 'merged.json');
  writeFileSync(merged, JSON.stringify([{ number: 1, title: '旧的', headRefName: 'feat/old', mergedAt: '2026-10-01T00:00:00Z', url: 'u1' }]));
  const gh = path.join(home, 'gh');
  // Only the merged-pull-request question is logged, after its answer is read: other parts of the office ask gh too.
  writeFileSync(gh, `#!/bin/sh\ncase "$*" in\n  *merged*) out=$(cat ${JSON.stringify(merged)}); echo "$@" >> ${JSON.stringify(merged)}.log; printf '%s' "$out" ;;\n  *) echo '[]' ;;\nesac\n`);
  chmodSync(gh, 0o755);
  const saved = { gh: process.env.AGENT_OFFICE_GH, repos: process.env.AGENT_OFFICE_MERGE_REPOS, poll: process.env.AGENT_OFFICE_MERGE_POLL_MS };
  Object.assign(process.env, { AGENT_OFFICE_GH: gh, AGENT_OFFICE_MERGE_REPOS: 'acme/repo', AGENT_OFFICE_MERGE_POLL_MS: '150' });
  t.after(() => {
    for (const [k, v] of [['AGENT_OFFICE_GH', saved.gh], ['AGENT_OFFICE_MERGE_REPOS', saved.repos], ['AGENT_OFFICE_MERGE_POLL_MS', saved.poll]] as const) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });
  const agents: HerdrAgent[] = [
    { pane_id: 'w1:pM', workspace_id: 'w1', tab_id: 'w1:tM', agent: 'claude', agent_status: 'working', cwd: repo },
    { pane_id: 'w2:p1', workspace_id: 'w2', name: 'button-alpha', agent: 'codex', agent_status: 'working', cwd: repo },
    { pane_id: 'w3:p1', workspace_id: 'w3', name: 'docs-bravo', agent: 'codex', agent_status: 'working', cwd: repo },
  ];
  const clock = { now: 1_000_000 };
  const cfg = loadConfig(['--home', path.join(home, 'state'), '--port', String(await freePort())]);
  cfg.source = 'herdr';
  const server = await startServer(cfg, {
    publicDir: path.join(home, 'public'),
    features: { ...NO_FEATURES, owl, mailbox: owl },
    herdr: {
      pollMs: 100_000,
      act: async () => ({ ok: true, out: '' }),
      sleep: async () => {},
      projectsFile: path.join(home, 'none.toml'),
      eventsFile: path.join(home, 'none.jsonl'),
      details: { book, roots: [roots], session: async () => undefined },
      owl: { enabled: owl, book, now: () => clock.now },
      run: async (args) => {
        if (args[0] === 'agent') return JSON.stringify({ result: { agents } });
        if (args[0] === 'workspace') return JSON.stringify({ result: { workspaces: [{ workspace_id: 'w1', label: 'main' }, { workspace_id: 'w2', label: 'A' }, { workspace_id: 'w3', label: 'B' }] } });
        if (args[0] === 'tab') return JSON.stringify({ result: { tabs: [{ tab_id: 'w1:tM', label: '主对话' }] } });
        return 'pane output';
      },
    },
  });
  t.after(() => server.shutdown());
  const base = `http://127.0.0.1:${cfg.port}`;
  const ws = new WebSocket(base.replace('http', 'ws') + '/ws', { origin: base, headers: { cookie: await signedCookie(base, server) } });
  const inbox: any[] = [];
  ws.on('message', (raw) => inbox.push(JSON.parse(raw.toString())));
  t.after(() => ws.terminate());
  const until = async (what: string, fn: () => boolean, ms = 4000) => {
    const end = Date.now() + ms;
    while (!fn() && Date.now() < end) await new Promise((r) => setTimeout(r, 10));
    assert.ok(fn(), `expected ${what}`);
  };
  await until('welcome', () => inbox.some((m) => m.t === 'welcome'));
  const lobby = server.floors().find((f) => f.id === 'herdr-all')!;
  /** The floor of the panes with no agent name (undefined while nobody sits there). */
  const other = () => server.floors().find((f) => f.id === 'herdr-other');
  const project = server.floors().find((f) => f.def.name === 'repo')!;
  /** Registers a task for `pane`, the way herdr-dispatch-watch does, with its brief in a task folder. */
  const dispatch = (name: string, pane: string, task: string) => {
    const dir = path.join(roots, task);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, '任务书.md'), `# ${task}\n`);
    const rows = JSON.parse(readFileSync(book, 'utf8'));
    rows[name] = { name, pane_id: pane, taskfile: path.join(dir, '任务书.md'), notify_target: 'w1:pM', registered_at: new Date().toISOString() };
    writeFileSync(book, JSON.stringify(rows));
    return dir;
  };
  return { server, base, ws, inbox, until, agents, clock, lobby, other, project, dispatch, merged };
}

test('the owl is off unless AGENT_OFFICE_OWL turns it on, and then the main conversation keeps its desk on 其他', async (t) => {
  assert.equal(featuresFromEnv({}).owl, false);
  assert.equal(featuresFromEnv({ AGENT_OFFICE_OWL: '1' }).owl, true);
  const o = await office(t, false);
  assert.equal(o.server.herdr.owl(), null);
  assert.deepEqual(o.server.herdr.workers(o.other()!).map((w) => w.name), ['主对话']);
  assert.deepEqual(o.server.herdr.workers(o.lobby), [], 'the lobby seats nobody');
});

test('the main conversation becomes the owl: off its desk, and flying each errand it runs', async (t) => {
  const o = await office(t, true);
  // At no desk anywhere: not in the lobby, and no 其他 floor opens for it.
  assert.deepEqual(o.server.herdr.workers(o.lobby), []);
  assert.equal(o.other(), undefined, 'the owl opens no floor of its own');
  assert.deepEqual(o.server.herdr.workers(o.project).map((w) => w.name).sort(), ['button-alpha', 'docs-bravo']);
  const owlId = o.server.herdr.owlId()!;
  assert.ok(owlId);
  assert.deepEqual({ ...o.server.herdr.owl(), worker: undefined }, { workerId: owlId, worker: undefined, waiting: false, trip: null });

  // Whoever arrives on a floor is told where it is.
  o.ws.send(JSON.stringify({ t: 'floor.go', floor: o.project.id }));
  await o.until('arriving on the project floor', () => o.inbox.some((m) => m.t === 'floor.enter' && m.floor === o.project.id));
  assert.equal(o.inbox.find((m) => m.t === 'floor.enter' && m.floor === o.project.id).owl.workerId, owlId);
  const owlMsgs = () => o.inbox.filter((m) => m.t === 'owl').map((m) => m.owl);
  const lastTrip = () => owlMsgs().at(-1)?.trip;

  // Dispatch: a task registered for button-alpha's pane sends a letter to button-alpha's desk on its floor.
  const devA = o.server.herdr.workers(o.project).find((w) => w.name === 'button-alpha')!;
  const taskDir = o.dispatch('button-alpha', 'w2:p1', '修好按钮');
  await o.server.herdr.refresh();
  await o.until('a delivery', () => lastTrip()?.errand === 'deliver');
  assert.deepEqual(lastTrip().stops, [{ floor: o.project.id, workerId: devA.id, deskId: devA.deskId, task: '修好按钮' }]);

  // Two more dispatches while it's out go together, in one trip, when it's back.
  const devB = o.server.herdr.workers(o.project).find((w) => w.name === 'docs-bravo')!;
  o.dispatch('docs-bravo', 'w3:p1', '写说明');
  await o.server.herdr.refresh();
  // Returned: button-alpha's handoff now starts 状态：已交回. It waits its turn behind the letter.
  writeFileSync(path.join(taskDir, '交回.md'), '状态：已交回\n\n做完了\n');
  await o.server.herdr.refresh();
  assert.equal(lastTrip().errand, 'deliver');
  assert.equal(lastTrip().stops.length, 1, 'a trip under way takes no more letters');
  o.clock.now += 13_000;
  await o.server.herdr.refresh();
  await o.until('the next delivery', () => lastTrip()?.errand === 'deliver' && lastTrip().stops[0].workerId === devB.id);
  o.clock.now += 13_000;
  await o.server.herdr.refresh();
  await o.until('a review', () => lastTrip()?.errand === 'review');
  assert.deepEqual(lastTrip().stops, [{ floor: o.project.id, workerId: devA.id, deskId: devA.deskId, task: '修好按钮' }]);
  o.clock.now += 16_000;
  await o.server.herdr.refresh();
  await o.until('home again', () => owlMsgs().at(-1)?.trip === null);

  // Merge: a pull request merged on button-alpha's branch sends the owl to the PR board on its floor.
  // (Only once gh has answered once: its first answer is history.)
  await o.until('gh asked', () => { try { return readFileSync(o.merged + '.log', 'utf8').length > 0; } catch { return false; } });
  writeFileSync(o.merged, JSON.stringify([
    { number: 1, title: '旧的', headRefName: 'feat/old', mergedAt: '2026-10-01T00:00:00Z', url: 'u1' },
    { number: 2, title: '新增：好东西', headRefName: 'button-alpha', mergedAt: '2026-10-03T00:00:00Z', url: 'u2' },
  ]));
  await o.until('a merge', () => lastTrip()?.errand === 'merge', 3000);
  assert.equal(lastTrip().stops[0].floor, o.project.id);
  assert.equal(lastTrip().stops[0].workerId, devA.id);

  // Waiting for the boss: the main conversation's pane asks a question.
  o.agents[0].agent_status = 'blocked';
  await o.server.herdr.refresh();
  await o.until('waiting', () => owlMsgs().at(-1)?.waiting === true);
});

test('the owl\'s card opens from any floor, and nobody else\'s does', async (t) => {
  const o = await office(t, true);
  o.agents.push({ pane_id: 'w4:p1', workspace_id: 'w1', agent: 'claude', agent_status: 'idle', cwd: '/' });
  await o.server.herdr.refresh();
  // A second pane with no name is not the main conversation: it keeps a desk on 其他.
  const stranger = o.server.herdr.workers(o.other()!)[0];
  assert.equal(stranger.name, 'main');
  o.ws.send(JSON.stringify({ t: 'floor.go', floor: o.project.id }));
  await o.until('arriving on the project floor', () => o.inbox.some((m) => m.t === 'floor.enter' && m.floor === o.project.id));
  o.ws.send(JSON.stringify({ t: 'desk.card', workerId: stranger.id }));
  o.ws.send(JSON.stringify({ t: 'desk.card', workerId: o.server.herdr.owlId() }));
  await o.until('the owl\'s card', () => o.inbox.some((m) => m.t === 'desk.card' && m.workerId === o.server.herdr.owlId()));
  assert.ok(!o.inbox.some((m) => m.t === 'desk.card' && m.workerId === stranger.id), 'the card of an employee on 其他 does not open from another floor');
  // Its terminal window opens from here too; that employee's still doesn't.
  o.ws.send(JSON.stringify({ t: 'worker.attach', workerId: stranger.id }));
  o.ws.send(JSON.stringify({ t: 'worker.attach', workerId: o.server.herdr.owlId() }));
  await o.until('the owl\'s terminal', () => o.inbox.some((m) => m.t === 'term.snapshot' && m.workerId === o.server.herdr.owlId()));
  assert.ok(!o.inbox.some((m) => m.t === 'term.snapshot' && m.workerId === stranger.id), 'the terminal of an employee on 其他 does not open from another floor');
});

test('which pane is the main conversation: its tab, then who the book reports to, then the only one', () => {
  const a = (pane_id: string, extra: Partial<HerdrAgent> = {}): HerdrAgent => ({ pane_id, workspace_id: 'w', ...extra });
  const tabs = new Map([['t1', '主对话'], ['t2', '3D办公室追问']]);
  assert.equal(pickMainPane([a('p1', { tab_id: 't2' }), a('p2', { tab_id: 't1' })], tabs, ['p1']), 'p2');
  assert.equal(pickMainPane([a('p1', { tab_id: 't2' }), a('p2')], new Map(), ['p1', 'p2']), 'p2', 'the newest dispatcher wins');
  assert.equal(pickMainPane([a('p1', { tab_id: 't2' }), a('p2')], new Map(), ['gone']), undefined, 'two strangers: nobody');
  assert.equal(pickMainPane([a('p1', { tab_id: 't2' }), a('p3', { name: 'dev' })], new Map(), []), 'p1');
  assert.equal(pickMainPane([a('p3', { name: 'dev', tab_id: 't1' })], tabs, ['p3']), undefined, 'a named agent is never the owl');
});

test('the main conversation is still found when its tab has lost the name 主对话', () => {
  // As on 2026-10-04 after herdr restarted: the tab came back as 文件夹, the book only names a named
  // manager, and the office keeper is a second unnamed pane. The workspace kept its name, 主控.
  const tabs = new Map([['wWS:t1', '文件夹'], ['wPS:t2', '办公室管理员']]);
  const spaces = new Map([['wWS', '主控'], ['wPS', 'agent-office']]);
  const agents: HerdrAgent[] = [
    { pane_id: 'wWS:p1', workspace_id: 'wWS', tab_id: 'wWS:t1', agent: 'claude' },
    { pane_id: 'wPS:p2', workspace_id: 'wPS', tab_id: 'wPS:t2', agent: 'codex' },
    { pane_id: 'wPS:p8', workspace_id: 'wPS', tab_id: 'wPS:t7', agent: 'claude', name: 'mgr-agent-office-2' },
  ];
  assert.equal(pickMainPane(agents, tabs, ['wPS:p8'], spaces), 'wWS:p1');
  // A folder opened beside it (an unnamed pane with no agent) doesn't hide it, in its tab or its workspace.
  const folder: HerdrAgent = { pane_id: 'wWS:p3', workspace_id: 'wWS', tab_id: 'wWS:t1' };
  assert.equal(pickMainPane([...agents, folder], tabs, [], spaces), 'wWS:p1');
  assert.equal(pickMainPane([...agents, folder], new Map([['wWS:t1', '主对话']]), [], new Map()), 'wWS:p1');
});

test('the main conversation is found by its folder after it moves to a new pane', () => {
  // As on 2026-10-07 after the main conversation restarted twice: its tab is called 主控, the book
  // still reports to its first pane, and a second Claude shares its workspace.
  const home = '/Users/boss/projects/main-agent';
  const tabs = new Map([['wYW:t3', '主控'], ['wYW:t2', 'seesee 宣传片'], ['wPS:t2', '办公室管理员']]);
  const spaces = new Map([['wYW', '主控'], ['wPS', 'agent-office']]);
  const agents: HerdrAgent[] = [
    { pane_id: 'wYW:p3', workspace_id: 'wYW', tab_id: 'wYW:t3', agent: 'claude', cwd: home },
    { pane_id: 'wYW:p2', workspace_id: 'wYW', tab_id: 'wYW:t2', agent: 'claude', cwd: '/Users/boss/projects/seesee-宣传片' },
    { pane_id: 'wPS:p2', workspace_id: 'wPS', tab_id: 'wPS:t2', agent: 'codex', cwd: '/Users/boss/projects/agent-office' },
  ];
  assert.equal(pickMainPane(agents, tabs, ['wWS:pQ'], spaces, home), 'wYW:p3');
  // Two Claudes in its folder: the newest pane, by workspace and then pane number.
  const older: HerdrAgent = { pane_id: 'wYW:p1', workspace_id: 'wYW', agent: 'claude', cwd: home };
  const oldest: HerdrAgent = { pane_id: 'wWS:pQ', workspace_id: 'wWS', agent: 'claude', cwd: home };
  assert.equal(pickMainPane([oldest, agents[0], older, ...agents.slice(1)], tabs, [], spaces, home), 'wYW:p3');
  assert.equal(pickMainPane([older, oldest], new Map(), [], new Map(), home), 'wYW:p1');
  // A Codex or a named Claude in that folder is not it.
  assert.equal(pickMainPane([{ ...agents[0], agent: 'codex' }, agents[1]], new Map(), [], new Map(), home), undefined);
  assert.equal(pickMainPane([{ ...agents[0], name: 'dev' }, agents[1], agents[2]], new Map(), [], new Map(), home), undefined);
});


test('posting over HTTP queues collection behind the owl’s current delivery', async (t) => {
  const o = await office(t, true);
  o.dispatch('button-alpha', 'w2:p1', '先送任务');
  await o.server.herdr.refresh();
  assert.equal(o.server.herdr.owl()?.trip?.errand, 'deliver');
  const res = await fetch(o.base + '/office/mailbox', { method: 'POST', headers: { origin: o.base, 'content-type': 'application/json' }, body: JSON.stringify({ text: '再取这封信', floor: o.project.id }) });
  assert.equal(res.status, 200);
  assert.equal(o.server.herdr.owl()?.trip?.errand, 'deliver');
  await o.until('posted event', () => o.inbox.some(m => m.t === 'mailbox.posted'));
  o.clock.now += 13_000;
  await o.server.herdr.refresh();
  await o.until('collection after delivery', () => o.inbox.some(m => m.t === 'owl' && m.owl?.trip?.errand === 'collect'));
  const trip = o.server.herdr.owl()?.trip;
  assert.equal(trip?.ms, 12000);
  assert.deepEqual(trip?.stops, [{ floor: o.project.id }]);
});
