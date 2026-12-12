// One long desk per project floor: who sits where, from the real herdr source through the server.
// herdr itself is simulated (its commands answer from a roster the test changes), nothing real is read.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { DESK_BY_ID, deskSeat } from '../src/shared/layout.js';
import { headSeat, isHeadSeat } from '../src/shared/long-table.js';
import { loadConfig } from '../src/server/config.js';
import { startServer } from '../src/server/server.js';

type Row = { name: string; status: string; tab?: string; display?: string };

async function office(t: test.TestContext, roster: () => Row[]) {
  const home = mkdtempSync(path.join(os.tmpdir(), 'long-desk-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const repo = path.join(home, 'repo');
  mkdirSync(repo);
  execFileSync('git', ['init', '-q'], { cwd: repo });
  const port = await new Promise<number>((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = (s.address() as net.AddressInfo).port; s.close(() => resolve(p)); }); });
  const cfg = loadConfig(['--home', path.join(home, 'state'), '--port', String(port)]);
  cfg.source = 'herdr';
  const server = await startServer(cfg, {
    publicDir: path.join(home, 'public'),
    herdr: {
      pollMs: 100_000,
      projectsFile: path.join(home, 'none.toml'),
      eventsFile: path.join(home, 'none'),
      run: async (args) => {
        const rows = roster();
        if (args[0] === 'agent') return JSON.stringify({ result: { agents: rows.map((r, i) => ({ pane_id: `w1:p-${r.name || "main"}`, workspace_id: 'w1', tab_id: `w1:t${i}`, name: r.name, display_agent: r.display, agent: 'claude', agent_status: r.status, cwd: repo })) } });
        if (args[0] === 'workspace') return JSON.stringify({ result: { workspaces: [{ workspace_id: 'w1', label: 'task' }] } });
        if (args[0] === 'tab') return JSON.stringify({ result: { tabs: rows.map((r, i) => ({ tab_id: `w1:t${i}`, workspace_id: 'w1', label: r.tab ?? r.name })) } });
        return '';
      },
    },
  });
  t.after(() => server.shutdown());
  await server.herdr.refresh();
  const floor = () => server.floors().find((f) => f.def.name === 'repo')!;
  const seats = () => new Map(server.herdr.workers(floor()).map((w) => [w.name, w.deskId]));
  return { server, floor, seats, refresh: () => server.herdr.refresh() };
}

const place = (id: string) => { const d = DESK_BY_ID.get(id); assert.ok(d, `${id} is a known seat`); return d; };
const named = (n: number, status: string, prefix = 'p') => Array.from({ length: n }, (_, i): Row => ({ name: `${prefix}${i}`, status }));

test('six people share one table: no gaps, no empty chairs, the manager at the head', async (t) => {
  const roster: Row[] = [{ name: 'mgr-demo', status: 'working' }, ...named(2, 'working', 'w'), ...named(1, 'blocked', 'q'), ...named(2, 'idle', 'i')];
  const o = await office(t, () => roster);
  const seats = o.seats();
  assert.equal(seats.size, 6);
  const ids = [...seats.values()];
  assert.equal(new Set(ids).size, 6, 'everyone has their own seat');
  assert.ok(ids.every((id) => id.startsWith('table-1-')), `all at table 1: ${ids}`);
  assert.equal(seats.get('mgr-demo'), headSeat(o.floor().plan.state().table!), 'the manager takes the head of the table');
  // No empty chair: the others fill the table from one end to the other, two rows facing each other.
  const sides = ids.filter((id) => !isHeadSeat(id)).map(place);
  const xs = [...new Set(sides.map((d) => d.x))].sort((a, b) => a - b);
  assert.equal(xs.length, 3, 'five people take three slots (the last has one chair)');
  const pitch = xs[1] - xs[0];
  xs.forEach((x, i) => assert.ok(Math.abs(x - xs[0] - i * pitch) < 1e-6, 'slots follow each other with no gap'));
  assert.equal(new Set(sides.map((d) => d.z)).size, 2, 'people sit on both sides');
  const plan = o.floor().plan.state();
  assert.deepEqual(plan.table, { sides: 5, head: true });
  assert.equal(plan.wing, 0, 'no back office for a team of six');
});

test('who sits where: workers in the middle, people waiting next to them, idle at the ends', async (t) => {
  const roster: Row[] = [...named(6, 'idle', 'i'), ...named(4, 'working', 'w'), ...named(4, 'blocked', 'q')];
  const o = await office(t, () => roster);
  const seats = o.seats();
  const xs = [...seats.values()].map((id) => place(id).x);
  const mid = (Math.min(...xs) + Math.max(...xs)) / 2;
  const away = (n: string) => Math.abs(place(seats.get(n)!).x - mid);
  const far = (prefix: string) => Math.max(...[...seats.keys()].filter((n) => n.startsWith(prefix)).map(away));
  const near = (prefix: string) => Math.min(...[...seats.keys()].filter((n) => n.startsWith(prefix)).map(away));
  assert.ok(far('w') <= near('q') + 1e-9, 'every working seat is closer to the middle than any waiting one');
  assert.ok(far('q') <= near('i') + 1e-9, 'every waiting seat is closer to the middle than any idle one');
});

test('nobody moves unless something changed, and a change moves only a few people', async (t) => {
  const roster: Row[] = [{ name: 'mgr-demo', status: 'working' }, ...named(5, 'working', 'w'), ...named(4, 'blocked', 'q'), ...named(5, 'idle', 'i')];
  const o = await office(t, () => roster);
  const before = o.seats();
  await o.refresh();
  assert.deepEqual([...o.seats()], [...before], 'a poll with nothing new keeps every seat');
  roster.find((r) => r.name === 'w2')!.status = 'idle';
  await o.refresh();
  const after = o.seats();
  const moved = [...before].filter(([n, id]) => after.get(n) !== id).map(([n]) => n);
  assert.ok(moved.includes('w2'), 'the one who went idle moves toward an end');
  assert.ok(moved.length <= 4, `a change moves only the people at the zone edges, moved: ${moved}`);
  assert.equal(after.get('mgr-demo'), headSeat(o.floor().plan.state().table!));
  assert.equal(new Set(after.values()).size, roster.length);
});

test('managers are found by agent name, by their Chinese name, or by their tab label, one at the head', async (t) => {
  const roster: Row[] = [{ name: 'demo-mgr', status: 'idle', tab: '演示 工程经理' }, { name: 'plain', status: 'working' }, { name: 'second', status: 'working', display: 'x 工程经理' }];
  const o = await office(t, () => roster);
  const seats = o.seats();
  assert.equal(seats.get('demo-mgr'), headSeat(o.floor().plan.state().table!));
  assert.notEqual(seats.get('second'), headSeat(o.floor().plan.state().table!), 'only one head seat');
  assert.deepEqual(o.floor().plan.state().table, { sides: 2, head: true });
});

test('more than a table holds: the second table sits right beside the first, and a shrinking team closes up', async (t) => {
  let roster: Row[] = named(26, 'working');
  const o = await office(t, () => roster);
  let ids = [...o.seats().values()];
  assert.equal(new Set(ids).size, 26);
  assert.equal(ids.filter((id) => id.startsWith('table-1-')).length, 20);
  assert.equal(ids.filter((id) => id.startsWith('table-2-')).length, 6);
  const one = place(ids.find((id) => id.startsWith('table-1-'))!), two = place(ids.find((id) => id.startsWith('table-2-'))!);
  assert.ok(Math.abs(two.z - one.z) < 6, 'the tables are side by side');
  roster = named(3, 'idle', 'p');
  await o.refresh();
  ids = [...o.seats().values()];
  assert.ok(ids.every((id) => id.startsWith('table-1-')), 'one table again');
  assert.deepEqual(o.floor().plan.state().table, { sides: 3, head: false });
});

test('the lobby seats nobody: a main conversation sits at the long table on 其他, even from a project folder', async (t) => {
  const roster: Row[] = [];
  const o = await office(t, () => roster);
  roster.push({ name: '', status: 'working' });
  await o.refresh();
  const lobby = o.server.floors().find((f) => f.def.name === '大厅')!;
  assert.deepEqual(o.server.herdr.workers(lobby), []);
  assert.deepEqual(lobby.plan.state().table, { sides: 0, head: false, dice: true, gacha: true, photo: true, bossCorner: true }, "a table for nobody, not the desks, the dice table, the capsule machine, the photo booth and the boss's corner");
  const [only] = o.server.herdr.workers(o.server.floors().find((f) => f.def.name === '其他')!);
  assert.ok(only.deskId.startsWith('table-1-'), only.deskId);
});

// Regression: the head is the near end approached from the elevator, not the far west end.
test('the engineering manager sits at the east head, facing both rows, even when the team overflows', async (t) => {
  for (const count of [0, 6, 26, 70]) {
    const o = await office(t, () => [{ name: 'lead', tab: '项目 工程经理', status: 'working' }, ...named(count, 'working')]);
    const manager = place(o.seats().get('lead')!);
    const first = [...o.seats().values()].filter(Boolean).map(place).filter((d) => d.table?.n === 1 && !d.table.head);
    assert.equal(manager.table?.head, true);
    assert.ok(first.every((d) => manager.x > d.x), 'manager must be at the east end nearest the main aisle');
    assert.equal(manager.z, -3, 'head sits on the first table centre line');
    const chair = deskSeat(manager, 0.93);
    assert.ok(chair.x > manager.x && Math.abs(chair.z - manager.z) < 1e-9, 'chair is east of the screen, facing west down both rows');
    assert.ok(chair.x + 0.6 < 4.4, 'head chair leaves the main aisle clear');
    assert.equal([...o.seats().values()].filter(Boolean).filter((id) => place(id).table?.head).length, 1);
  }
});

test('closing the manager leaves the head empty and keeps every other employee in their seat', async (t) => {
  let roster: Row[] = [{ name: 'mgr-demo', status: 'working' }, ...named(6, 'working')];
  const o = await office(t, () => roster);
  const before = o.seats();
  roster = roster.filter((r) => r.name !== 'mgr-demo');
  await o.refresh();
  const after = o.seats();
  assert.equal(after.size, 6);
  for (const [name, id] of after) {
    assert.equal(place(id).table?.head, undefined, 'ordinary employees never take the reserved head');
    assert.equal(id, before.get(name), `${name} keeps their seat after the manager leaves`);
  }
});
