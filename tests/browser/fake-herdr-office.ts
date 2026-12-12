// A local office (default port 4708) whose herdr is simulated: it reads the roster from a JSON file on
// every poll, so a browser acceptance run can change who works, waits or sleeps and watch the table
// follow. A roster file that is not a list makes every herdr command fail, as when herdr is down.
// Usage: node --import tsx tests/browser/fake-herdr-office.ts <roster.json> [port]
// The roster is a list of { name, status: working | blocked | idle | done, tab? } (a tab label with
// 「工程经理」 makes a manager). Every pane's live terminal shows the same simulated screen (SCREEN), so a
// card's or a window's terminal can be opened and looked at. Nothing here touches a real herdr pane.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startServer } from '../../src/server/server.js';
import { signedCookie } from '../support/visitor-auth.js';
import { sourceConfig } from '../../src/server/herdr/mode.js';

const [rosterFile, port = '4708'] = process.argv.slice(2);
if (!rosterFile) throw new Error('usage: fake-herdr-office.ts <roster.json> [port]');
const home = mkdtempSync(path.join(os.tmpdir(), 'fake-herdr-'));
const repo = path.join(home, 'demo-project');
mkdirSync(repo);
execFileSync('git', ['init', '-q'], { cwd: repo });
const cfg = sourceConfig(['--source', 'herdr', '--port', port, '--home', path.join(home, 'state')]);

/** A pane's screen, 100 × 30: colored lines with Chinese, box drawing and a prompt at the bottom. */
const SCREEN = { cols: 100, rows: 30 };
const screen = () => {
  const lines = ['\x1b[1;36m╭─ 模拟窗格 ──────────────────────────────╮\x1b[0m', '\x1b[1;36m│\x1b[0m Ghostty grid check: ilI1 O0o | 中文边缘 \x1b[1;36m│\x1b[0m', '\x1b[1;36m╰─────────────────────────────────────────╯\x1b[0m'];
  for (let i = 1; lines.length < SCREEN.rows - 1; i++) lines.push(`\x1b[3${i % 7 + 1}mLINE ${String(i).padStart(3, '0')} The quick brown fox 中文行 ${'#'.repeat(i % 20)}\x1b[0m`);
  lines.push('\x1b[1;32m❯\x1b[0m echo sample');
  return `\x1b[H\x1b[2J${lines.join('\r\n')}`;
};

type Row = { name: string; status: string; tab?: string; title?: string; cwd?: string; project?: string; asking?: string };
/** The roster as the file has it; a file that isn't a list stands for herdr being unreachable. */
const roster = (): Row[] | undefined => {
  try {
    const rows = JSON.parse(readFileSync(rosterFile, 'utf8'));
    return Array.isArray(rows) ? rows : undefined;
  } catch {
    return undefined;
  }
};

const projectsFile = path.join(home, 'projects.toml');
writeFileSync(projectsFile, (roster() ?? []).filter(r => r.cwd && r.project).map((r, i) => `[projects.test${i}]\nname = ${JSON.stringify(r.project)}\nrepo = ${JSON.stringify(r.cwd)}\nother_repos = []\n`).join('\n'));
const office = await startServer(cfg, {
  ...(process.env.FAKE_OFFICE_PUBLIC ? { publicDir: process.env.FAKE_OFFICE_PUBLIC } : {}),
  herdr: {
    pollMs: 500,
    size: async () => SCREEN,
    observe: (_pane, frame) => {
      const timer = setTimeout(() => frame({ ...SCREEN, full: true, data: screen() }), 100);
      return () => clearTimeout(timer);
    },
    projectsFile,
    eventsFile: path.join(home, 'none'),
    run: async (args) => {
      const rows = roster();
      if (!rows) return '';
      if (args[0] === 'agent') return JSON.stringify({ result: { agents: rows.map((r, i) => ({ pane_id: `w1:p${i}`, workspace_id: 'w1', tab_id: `w1:t${i}`, name: r.name, agent: 'claude', agent_status: r.status, state_change_seq: [...r.status + (r.asking ?? '')].reduce((n, c) => (n * 31 + c.codePointAt(0)!) >>> 0, 0), cwd: r.cwd ?? repo, terminal_title_stripped: r.title ?? `任务 ${r.name}` })) } });
      if (args[0] === 'workspace') return JSON.stringify({ result: { workspaces: [{ workspace_id: 'w1', label: '演示' }] } });
      if (args[0] === 'tab') return JSON.stringify({ result: { tabs: rows.map((r, i) => ({ tab_id: `w1:t${i}`, workspace_id: 'w1', label: r.tab ?? r.name })) } });
      if (args[0] === 'pane' && args[1] === 'read') return rows[Number(args[2].split(':p')[1])]?.asking ?? 'simulated pane output';
      return 'simulated pane output';
    },
  },
});
// An optional fixture session uses the real one-use login entrance; no auth policy is bypassed.
if (process.env.FAKE_OFFICE_SESSION_FILE) writeFileSync(process.env.FAKE_OFFICE_SESSION_FILE, await signedCookie(`http://127.0.0.1:${port}`, office), { mode: 0o600 });
console.log(`fake herdr office on http://127.0.0.1:${port} (roster ${rosterFile}; home ${home})`);
const stop = () => { office.shutdown(); rmSync(home, { recursive: true, force: true }); process.exit(0); };
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
