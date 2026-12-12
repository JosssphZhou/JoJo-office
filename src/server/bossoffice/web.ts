// The browser build of Balatro that the boss's monitor can play in front of you (see scripts/balatro-web/): a
// love.js bundle made on this Mac from the Balatro installed here. It lives outside the repository, in
// ~/.local/state/agent-office-balatro-web/web, and the office serves it to this machine only. If the folder
// isn't there, the office just doesn't offer it.
import { existsSync, realpathSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.wasm': 'application/wasm',
  '.data': 'application/octet-stream',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
};

/** Where the bundle is: `AGENT_OFFICE_BALATRO_WEB_DIR`, else under ~/.local/state. */
export const balatroWebDir = (): string => path.resolve(process.env.AGENT_OFFICE_BALATRO_WEB_DIR ?? path.join(os.homedir(), '.local/state/agent-office-balatro-web/web'));

/** Whether the bundle has been built here: its page and its game data are both there. */
export function balatroWebReady(dir = balatroWebDir()): boolean {
  return existsSync(path.join(dir, 'index.html')) && existsSync(path.join(dir, 'game.data'));
}

/** The file of the bundle that `rel` (a path under the bundle's URL) names, or undefined when it's missing, a folder or outside the bundle. */
export function balatroWebFile(rel: string, dir = balatroWebDir()): { file: string; type: string; size: number } | undefined {
  const clean = rel === '' || rel.endsWith('/') ? `${rel}index.html` : rel;
  const file = path.resolve(dir, clean);
  if (!file.startsWith(dir + path.sep)) return undefined;
  try {
    // A link inside the folder that leads out of it doesn't count as inside.
    const root = realpathSync(dir);
    if (!realpathSync(file).startsWith(root + path.sep)) return undefined;
    const s = statSync(file);
    if (!s.isFile()) return undefined;
    return { file, type: MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream', size: s.size };
  } catch {
    return undefined;
  }
}
