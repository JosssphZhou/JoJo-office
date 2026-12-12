import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import { loadConfig } from '../src/server/config.js';
import type { HerdrAgent } from '../src/server/herdr/mapping.js';
import { startServer } from '../src/server/server.js';

// A herdr pane that closes is its worker sent home. On the space station that's out of the airlock, so
// the floor has to keep it (worker.remove carries the jail with it in), or the browser only sees it
// walk out with its box. On the office it walks out as before, and nobody is kept.

const freePort = () => new Promise<number>((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const port = (s.address() as net.AddressInfo).port; s.close(() => resolve(port)); }); });

async function closePane(t: test.TestContext, map?: string) {
  const home = mkdtempSync(path.join(os.tmpdir(), 'office-airlock-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const repo = path.join(home, 'repo');
  mkdirSync(repo);
  execFileSync('git', ['init', '-q'], { cwd: repo });
  const state = path.join(home, 'state');
  // The building's map, as ⚙️ Settings saves it (server/maps.ts keeps it in the data folder).
  mkdirSync(path.join(state, '.agent-office'), { recursive: true });
  if (map) writeFileSync(path.join(state, '.agent-office', 'map.json'), JSON.stringify({ pick: map, by: 'test', at: 0 }));
  const cfg = loadConfig(['--home', state, '--port', String(await freePort())]);
  cfg.source = 'herdr';
  let agents: HerdrAgent[] = [
    { pane_id: 'w1:p1', workspace_id: 'w1', name: 'stays', cwd: repo, tab_id: 'w1:t1' },
    { pane_id: 'w1:p2', workspace_id: 'w1', name: 'leaves', cwd: repo, tab_id: 'w1:t1' },
  ];
  const office = await startServer(cfg, { publicDir: path.join(home, 'public'), herdr: { pollMs: 100_000, projectsFile: path.join(home, 'none.toml'), eventsFile: path.join(home, 'none'), run: async (args) => {
    if (args[0] === 'agent') return JSON.stringify({ result: { agents } });
    if (args[0] === 'workspace') return JSON.stringify({ result: { workspaces: [{ workspace_id: 'w1', label: '太空站' }] } });
    if (args[0] === 'tab') return JSON.stringify({ result: { tabs: [{ tab_id: 'w1:t1', label: '测试' }] } });
    return 'fixture pane output';
  } } });
  t.after(() => office.shutdown());
  const floor = office.floors().find((f) => office.herdr.workers(f).length === 2)!;
  const leaving = office.herdr.workers(floor).find((w) => w.name === 'leaves')!;

  const base = `http://127.0.0.1:${cfg.port}`;
  const ws = new WebSocket(base.replace('http', 'ws') + '/ws', { origin: base });
  const inbox: any[] = [];
  ws.on('message', (raw) => inbox.push(JSON.parse(raw.toString())));
  t.after(() => ws.terminate());
  const until = async (fn: () => unknown) => {
    const end = Date.now() + 4000;
    while (!fn() && Date.now() < end) await new Promise((r) => setTimeout(r, 10));
    assert.ok(fn(), 'expected the message within four seconds');
    return fn();
  };
  await until(() => inbox.some((m) => m.t === 'welcome'));
  ws.send(JSON.stringify({ t: 'floor.go', floor: floor.id }));
  await until(() => inbox.some((m) => m.t === 'floor.enter' && m.floor === floor.id));

  const all = agents;
  agents = agents.slice(0, 1);
  await office.herdr.refresh();
  const removed = await until(() => inbox.find((m) => m.t === 'worker.remove' && m.workerId === leaving.id));
  /** The same pane opens again: its worker is back at its desk. */
  const reopen = async () => {
    agents = all;
    await office.herdr.refresh();
    return until(() => inbox.find((m) => m.t === 'jail.update'));
  };
  return { removed, floor, leaving, reopen };
}

test('a herdr pane closed on the space station is kept, to be blown out of the airlock', async (t) => {
  const { removed, floor, leaving } = await closePane(t, 'station');
  assert.deepEqual(removed.jail?.prisoners.map((p: { id: string; name: string }) => [p.id, p.name]), [[leaving.id, leaving.name]]);
  assert.deepEqual(floor.jail.state().prisoners.map((p) => p.id), [leaving.id]);
});

test('a closed pane that opens again is let out of the dungeon, and the floor sees it go', async (t) => {
  const { floor, leaving, reopen } = await closePane(t, 'station');
  assert.deepEqual(floor.jail.state().prisoners.map((p) => p.id), [leaving.id]);
  const update = await reopen();
  assert.deepEqual(floor.jail.state().prisoners, []);
  assert.deepEqual(update.jail.prisoners, []);
});

test('a herdr pane closed on the office walks out with its box, and nobody is kept', async (t) => {
  const { removed, floor } = await closePane(t);
  assert.equal(removed.jail, undefined);
  assert.deepEqual(floor.jail.state().prisoners, []);
});
