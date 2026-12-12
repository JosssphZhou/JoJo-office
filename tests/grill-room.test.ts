import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../src/server/config.js';
import { startServer } from '../src/server/server.js';
import type { HerdrAgent } from '../src/server/herdr/mapping.js';
import type { GrillState } from '../src/shared/grill-room.js';

const freePort = () => new Promise<number>((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const port = (s.address() as net.AddressInfo).port; s.close(() => resolve(port)); }); });

test('grilling panes meet on their own floor, the main-agent one in the lobby, and show final once their spec is found', async (t) => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'office-grill-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const repo = path.join(home, 'shop'); const lobby = path.join(home, 'main-agent'); const roots = path.join(home, 'handoffs');
  for (const dir of [repo, lobby]) { mkdirSync(dir); execFileSync('git', ['init', '-q'], { cwd: dir }); }
  mkdirSync(path.join(roots, '结账追问'), { recursive: true });
  mkdirSync(path.join(roots, '本地化'), { recursive: true });
  writeFileSync(path.join(roots, '本地化', '窗格ID'), 'w1:p3\n');
  const cfg = loadConfig(['--home', path.join(home, 'state'), '--port', String(await freePort())]); cfg.source = 'herdr';
  const agents: HerdrAgent[] = [
    { pane_id: 'w1:p1', workspace_id: 'w1', name: 'mgr-shop', cwd: repo },
    { pane_id: 'w1:p2', workspace_id: 'w1', name: 'shop-grill-opus', display_agent: '结账 追问', cwd: repo, focused: true },
    { pane_id: 'w1:p3', workspace_id: 'w1', name: 'l10n-grill-opus', display_agent: '本地化追问', cwd: lobby },
  ];
  const office = await startServer(cfg, { publicDir: path.join(home, 'public'), herdr: { pollMs: 100_000, projectsFile: path.join(home, 'projects.toml'), eventsFile: path.join(home, 'none'), grill: { roots: [roots], lobby, lookMs: 0 }, run: async (args) => {
    if (args[0] === 'agent') return JSON.stringify({ result: { agents } });
    if (args[0] === 'workspace') return JSON.stringify({ result: { workspaces: [{ workspace_id: 'w1', label: '验证' }] } });
    if (args[0] === 'tab') return JSON.stringify({ result: { tabs: [] } });
    return '';
  } } });
  t.after(() => office.shutdown());
  const grills = async (): Promise<GrillState> => (await fetch(`http://127.0.0.1:${cfg.port}/meetings/grills`)).json() as Promise<GrillState>;
  /** Polls herdr until `ok` holds (the folders are looked for in the background). */
  const until = async (ok: (s: GrillState) => boolean) => {
    let s = await grills();
    for (const end = Date.now() + 4000; !ok(s) && Date.now() < end; s = await grills()) { await office.herdr.refresh(); await new Promise((r) => setTimeout(r, 20)); }
    return s;
  };

  // Each sits at its floor's meeting table: the project pane on the shop floor, the main-agent pane in the lobby (no floor of its own).
  const seated = await until((s) => s.grills.length === 2);
  const where = Object.fromEntries(seated.grills.map((g) => [g.topic, { floor: office.floors().find((f) => f.id === g.floor)?.def.name, chair: g.chair, boss: g.boss }]));
  assert.deepEqual(where, { '结账 追问': { floor: 'shop', chair: 'meeting-2', boss: true }, '本地化追问': { floor: '大厅', chair: 'meeting-2', boss: false } });
  assert.ok(!office.floors().some((f) => f.def.name === 'main-agent'), 'the main-agent repository gets no floor of its own');

  // Specs written in the folders found by label and by 窗格ID: both final.
  writeFileSync(path.join(roots, '结账追问', '规格.md'), '# 规格\n');
  writeFileSync(path.join(roots, '本地化', '规格.md'), '# 规格\n');
  const done = await until((s) => s.grills.every((g) => g.done));
  assert.deepEqual(done.grills.map((g) => g.done), [true, true]);

  // A folder found by its label and then renamed is looked for again, and found by the 窗格ID written into it.
  renameSync(path.join(roots, '结账追问'), path.join(roots, '结账页改版'));
  const lost = await until((s) => !s.grills.find((g) => g.topic === '结账 追问')?.done);
  assert.equal(lost.grills.find((g) => g.topic === '结账 追问')?.done, false);
  writeFileSync(path.join(roots, '结账页改版', '窗格ID'), 'w1:p2\n');
  const found = await until((s) => !!s.grills.find((g) => g.topic === '结账 追问')?.done);
  assert.equal(found.grills.find((g) => g.topic === '结账 追问')?.done, true);
});
