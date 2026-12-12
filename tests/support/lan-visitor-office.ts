// One isolated real office, with simulated employee panes, for HTTP/WS and browser acceptance.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { loadConfig } from '../../src/server/config.js';
import { startServer } from '../../src/server/server.js';
import { NO_FEATURES, type OfficeFeatures } from '../../src/shared/features.js';

const freePort = () => new Promise<number>(resolve => {
  const s = net.createServer(); s.listen(0, '127.0.0.1', () => {
    const port = (s.address() as net.AddressInfo).port;
    s.close(() => resolve(port));
  });
});
export async function lanOffice(publicDir?: string, features: Partial<OfficeFeatures> = {}) {
  const home = mkdtempSync(path.join(os.tmpdir(), 'office-lan-visitor-'));
  const repo = path.join(home, 'private-repo'); mkdirSync(repo);
  execFileSync('git', ['init', '-q', repo]);
  writeFileSync(path.join(repo, 'README.md'), 'PRIVATE_LOCAL_BOOKSHELF');
  const book = path.join(home, 'book.json');
  writeFileSync(book, JSON.stringify({ dev: { name: '阿岩', pane_id: 'w1:dev', notify_target: 'w1:main', taskfile: path.join(home, 'PRIVATE_TASK.md') } }));
  writeFileSync(path.join(home, 'PRIVATE_TASK.md'), 'PRIVATE_MAIN_TASK');
  if (!publicDir) {
    publicDir = path.join(home, 'public'); mkdirSync(publicDir);
    writeFileSync(path.join(publicDir, 'index.html'), '<html><head></head><body>REAL OFFICE</body></html>');
    mkdirSync(path.join(publicDir, 'assets'));
    mkdirSync(path.join(publicDir, 'signals', 'custom'), { recursive: true });
    writeFileSync(path.join(publicDir, 'assets', 'index-fixture.js'), '/* public page */');
    writeFileSync(path.join(publicDir, 'assets', 'original-fixture.png'), 'PRIVATE_ORIGINAL_SIGNAL');
    writeFileSync(path.join(publicDir, 'signals', 'custom', 'wave.svg'), '<svg/>');
    writeFileSync(path.join(publicDir, 'index.html.gz'), 'PRIVATE_RAW_FEATURES');
  }
  const port = await freePort(), lanPort = await freePort();
  const cfg = loadConfig(['--home', path.join(home, 'state'), '--port', String(port), '--no-open']);
  cfg.source = 'herdr';
  // The photo booth's folder, in place of the boss's ~/Pictures/3D 办公室合照 (server/photo-booth.ts).
  cfg.photoDir = path.join(home, 'photos');
  const calls: string[][] = [];
  let privateTitle = 'PRIVATE_TERMINAL_TITLE';
  let emitFrame = () => {};
  const office = await startServer(cfg, {
    publicDir, lanVisitor: { port: lanPort }, features: { ...NO_FEATURES, king: '老板', ...features },
    herdr: {
      namer: null, pollMs: 100000, projectsFile: path.join(home, 'none.toml'), eventsFile: path.join(home, 'none.events'),
      details: { book, roots: [home], session: async () => undefined },
      owl: { book },
      run: async args => {
        calls.push(args);
        if (args[0] === 'agent') return JSON.stringify({ result: { agents: [
          { pane_id: 'w1:dev', workspace_id: 'w1', tab_id: 'w1:devtab', name: '阿岩', agent: 'claude', agent_status: 'working', cwd: repo, terminal_title_stripped: privateTitle },
          { pane_id: 'w1:main', workspace_id: 'w1', tab_id: 'w1:maintab', agent: 'claude', agent_status: 'working', cwd: repo, terminal_title_stripped: 'PRIVATE_MAIN_CONVERSATION' },
        ] } });
        if (args[0] === 'workspace') return JSON.stringify({ result: { workspaces: [{ workspace_id: 'w1', label: 'PRIVATE_WORKSPACE' }] } });
        if (args[0] === 'tab') return JSON.stringify({ result: { tabs: [{ tab_id: 'w1:devtab', workspace_id: 'w1', label: '阿岩' }, { tab_id: 'w1:maintab', workspace_id: 'w1', label: '主对话' }] } });
        if (args[0] === 'pane') return 'PRIVATE_TERMINAL_TEXT';
        return '';
      },
      act: async args => { calls.push(args); return { ok: false, out: 'fixture refuses pane actions' }; },
      size: async () => ({ cols: 80, rows: 24 }),
      observe: (_pane, frame) => {
        emitFrame = () => frame({ cols: 80, rows: 24, full: true, data: '\x1b[H\x1b[2J只读模拟终端\r\nPRIVATE_GRANTED_TERMINAL' });
        const timer = setTimeout(emitFrame, 20);
        return () => clearTimeout(timer);
      },
    },
  });
  // The old server accepts unknown StartOptions at runtime but never opens this listener.
  return { ...office, home, repo, cfg, port, lanPort, calls, publicDir,
    repaint: () => emitFrame(),
    privateUpdate: async () => { privateTitle = 'PRIVATE_UPDATED_TITLE'; await office.herdr.refresh(); },
    cleanup: async () => {
      office.shutdown();
      await new Promise(r => setTimeout(r, 200));
      rmSync(home, { recursive: true, force: true, maxRetries: 3 });
    },
  };
}
