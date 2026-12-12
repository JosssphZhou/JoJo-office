// The spot north of the long table, in front of the task queue (CABINET in shared/layout.ts): the arcade
// that stood there is gone from every office, and the dispatcher machine built on its cabinet stays off,
// with its letter box. So the spot is open floor everywhere, for the pets and the walking grid too.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { DISPATCHER_MACHINE } from '../src/shared/dispatcher-machine.js';
import { CABINET } from '../src/shared/layout.js';
import { FREESTANDING, STOPS } from '../src/shared/flow.js';
import { OFFICE_NAV, officeNav } from '../src/shared/nav.js';
import { featuresFromEnv } from '../src/shared/features.js';
import { MAILBOX_PATH } from '../src/shared/mailbox.js';
import { routesFor } from '../src/server/http/routes/index.js';
import { loadConfig } from '../src/server/config.js';
import { startServer } from '../src/server/server.js';
import { HELP_ROWS, VISITOR_HELP_ROWS, helpRowId } from '../src/client/ui/help.js';

const source = (file: string) => readFileSync(new URL(`../src/client/${file}`, import.meta.url), 'utf8');

test('the native office walks straight through where the arcade stood', () => {
  assert.equal(OFFICE_NAV.walkable(CABINET.x, CABINET.z), true);
  const from: [number, number] = [CABINET.x - 2, CABINET.z];
  const to: [number, number] = [CABINET.x + 2, CABINET.z];
  assert.equal(OFFICE_NAV.clearLine(from, to), true);
  assert.equal(officeNav({ sides: 8, head: false }).clearLine(from, to), true, 'a project floor too');
});

test('the herdr observer leaves the spot open in the lobby and upstairs: the pets and the walking grid go through it', async (t) => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'lobby-spot-'));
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
        if (args[0] === 'agent') return JSON.stringify({ result: { agents: [{ pane_id: 'w1:p1', workspace_id: 'w1', name: 'a01', agent: 'claude', agent_status: 'working', cwd: repo }] } });
        if (args[0] === 'workspace') return JSON.stringify({ result: { workspaces: [{ workspace_id: 'w1', label: 'task' }] } });
        return '';
      },
    },
  });
  t.after(() => server.shutdown());
  await server.herdr.refresh();
  const lobby = server.floors().find((f) => f.id === 'herdr-all')!;
  const project = server.floors().find((f) => f.def.name === 'repo')!;
  // The shape is what the pets go by, and what the page's walking grid goes by (its plan).
  assert.equal(officeNav(lobby.plan.shape).walkable(CABINET.x, CABINET.z), true, 'the lobby');
  assert.equal(officeNav(project.plan.shape).walkable(CABINET.x, CABINET.z), true, 'a project floor');
});

test('the dispatcher machine stays off: nothing stands in the spot and there is nowhere to stand to use it', () => {
  assert.equal(DISPATCHER_MACHINE, false);
  assert.match(source('features/slot/index.ts'), /if \(!cab \|\| !DISPATCHER_MACHINE\) return;/);
  assert.deepEqual(FREESTANDING.filter((f) => f.name === 'arcade' || f.name === 'dispatcher'), []);
  assert.deepEqual(STOPS.filter((s) => s.name === 'arcade' || s.name === 'dispatcher'), []);
});

test('the letter box stays off with its setting on, so the page has none and the office serves no address for it', () => {
  const f = featuresFromEnv({ AGENT_OFFICE_OWL: '1', AGENT_OFFICE_MAILBOX: '1' });
  assert.equal(f.owl, true);
  assert.equal(f.mailbox, false);
  const paths = routesFor(f).flatMap((r) => (r.path === undefined ? [r.prefix] : [r.path].flat()));
  assert.ok(!paths.includes(MAILBOX_PATH));
});

test('the native and visitor controls list neither the arcade nor the dispatcher machine', () => {
  for (const rows of [HELP_ROWS, VISITOR_HELP_ROWS]) {
    const ids = rows.map(([k]) => helpRowId(k));
    assert.ok(!ids.includes('icon:joystick'));
    assert.ok(!ids.includes('icon:send'));
    for (const [, text] of rows) assert.doesNotMatch(text, /BLOCKFALL|arcade|dispatcher machine|letter box/i, text);
  }
});
