// A disposable local office for the away evidence (tests/browser/away-acting.mjs): herdr-shaped like
// the live office, with the boss crowned and their away state kept in a temporary file, and nothing
// sent to any real pane (herdr is answered here, as tests/support/away-office.ts does). How long the
// computer has gone untouched is read from `<home>/idle-ms` (write a number of ms there), checked every
// second, so the 15-minute fallback can be shown without waiting 15 minutes.
//
//   npx tsx tests/browser/away-office.ts <port> [boss name]
//
// It prints its home folder and the shared password, and deletes the folder when stopped (Ctrl+C).
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../../src/server/config.js';
import { startServer } from '../../src/server/server.js';
import { NO_FEATURES } from '../../src/shared/features.js';
import type { HerdrAgent } from '../../src/server/herdr/mapping.js';

const [portArg, king = 'Demo Boss'] = process.argv.slice(2);
const port = Number(portArg);
if (!port || port === 4610) throw new Error('Pick a free test port, never the live office on 4610');
const home = mkdtempSync(path.join(os.tmpdir(), 'away-acting-'));
const repo = path.join(home, 'repo');
mkdirSync(repo);
execFileSync('git', ['init', '-q', repo]);
const book = path.join(home, 'book.json');
writeFileSync(book, '{}');
const idleFile = path.join(home, 'idle-ms');
writeFileSync(idleFile, '0');
const password = 'away-acting-test-only';
const agents: HerdrAgent[] = [{ pane_id: 'w1:p1', workspace_id: 'w1', tab_id: 'w1:t1', agent: 'claude', agent_status: 'idle', cwd: repo }];
const cfg = loadConfig(['--home', path.join(home, 'state'), '--port', String(port), '--host', '127.0.0.1', '--password', password, '--no-open']);
cfg.source = 'herdr';
const sent: string[] = [];
const server = await startServer(cfg, {
  publicDir: path.resolve(import.meta.dirname, '../../dist/public'),
  features: { ...NO_FEATURES, king },
  away: {
    env: { AGENT_OFFICE_PRESENCE_FILE: path.join(home, 'presence.json'), AGENT_OFFICE_KING: king },
    readIdle: async () => Number(readFileSync(idleFile, 'utf8')) || 0,
    every: (tick, _ms) => {
      const timer = setInterval(() => void tick(), 1000);
      return () => clearInterval(timer);
    },
  },
  herdr: {
    pollMs: 100000,
    projectsFile: path.join(home, 'none.toml'),
    eventsFile: path.join(home, 'none.jsonl'),
    details: { book, roots: [path.join(home, 'handoffs')], session: async () => undefined },
    owl: { enabled: false, book },
    sleep: async () => {},
    act: async (args) => {
      sent.push(args.join(' '));
      return { ok: true, out: '' };
    },
    run: async (args) => {
      if (args[0] === 'agent' && args[1] === 'list') return JSON.stringify({ result: { agents } });
      if (args[0] === 'agent') return JSON.stringify({ result: { agent: { agent_status: 'idle', state_change_seq: 0 } } });
      if (args[0] === 'workspace') return JSON.stringify({ result: { workspaces: [{ workspace_id: 'w1', label: '测试' }] } });
      if (args[0] === 'tab') return JSON.stringify({ result: { tabs: [{ tab_id: 'w1:t1', label: '主对话' }] } });
      return '';
    },
  },
});
console.log(JSON.stringify({ url: `http://127.0.0.1:${port}`, home, idleFile, password }));
const stop = async () => {
  await server.shutdown();
  rmSync(home, { recursive: true, force: true });
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
