import test from 'node:test';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import os from 'node:os';
import path from 'node:path';

const binary = path.resolve('desktop/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron');
// Packaging dependencies are optional for server-only installs. A desktop development
// checkout runs the real entry, preload and permission handlers, with no visible window.
test('desktop menu shares to another member and denied OS access offers the fixed settings action',
  { skip: !existsSync(binary), timeout: 90000 }, async () => {
    const home = await mkdtemp(path.join(os.tmpdir(), 'office-screen-e2e-'));
    const reservation = createServer();
    await new Promise(resolve => reservation.listen(0, '127.0.0.1', resolve));
    const port = reservation.address().port;
    await new Promise(resolve => reservation.close(resolve));
    let office;
    try {
      const { sourceConfig } = await import('../../src/server/herdr/mode.ts');
      const { startServer } = await import('../../src/server/server.ts');
      const { NO_FEATURES } = await import('../../src/shared/features.ts');
      const cfg = sourceConfig(['--source', 'herdr', '--port', String(port), '--home', home]);
      office = await startServer(cfg, { features: NO_FEATURES, lanVisitor: null, herdr: {
        pollMs: 500, projectsFile: path.join(home, 'none.toml'), eventsFile: path.join(home, 'none'),
        run: async args => JSON.stringify({ result: { [args[0] === 'agent' ? 'agents' : args[0] === 'workspace' ? 'workspaces' : 'tabs']: [] } }),
      } });
      const output = process.env.SCREEN_SHARE_EVIDENCE ?? path.resolve('dist/screen-share-evidence');
      const { stdout } = await promisify(execFile)(process.execPath,
        ['tests/browser/desktop-screen-share.mjs', `http://127.0.0.1:${port}`, output],
        { timeout: 70000, maxBuffer: 1024 * 1024 });
      console.log(stdout.trim());
    } finally {
      await office?.shutdown();
      await rm(home, { recursive: true, force: true });
    }
  });
