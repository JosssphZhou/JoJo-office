import { execFile } from 'node:child_process';
import path from 'node:path';
import { herdrBin } from '../herdr/bin.js';
import type { Size } from '../live-terminal/size.js';

const read = (file: string, args: string[]) => new Promise<string>((resolve, reject) => {
  execFile(file, args, { timeout: 2000, maxBuffer: 2 << 20 }, (err, out) => err ? reject(err) : resolve(out));
});
export interface Attachment { file: string; args: string[]; env: Record<string, string>; session: string }
/** Preserve only session routing, never the parent pane's identity. Explicit test sessions discard live sockets. */
export function attachment(env: NodeJS.ProcessEnv): Attachment {
  const session = env.AGENT_OFFICE_BOSS_HERDR_SESSION || env.HERDR_SESSION || 'default';
  const clean = Object.fromEntries(Object.entries(env).filter(([k, v]) => v !== undefined && !k.startsWith('HERDR_'))) as Record<string, string>;
  if (!env.AGENT_OFFICE_BOSS_HERDR_SESSION) {
    for (const k of ['HERDR_SOCKET_PATH', 'HERDR_CLIENT_SOCKET_PATH', 'HERDR_CONFIG_PATH']) if (env[k]) clean[k] = env[k]!;
  }
  clean.TERM = 'xterm-256color';
  return { file: herdrBin(env), args: ['--session', session], env: clean, session };
}
/** A second client must follow the primary outer TTY, not resize it to the browser's cells. */
export function primarySize(source: Attachment, env: NodeJS.ProcessEnv): () => Promise<Size | undefined> {
  let tty: string | undefined;
  let primaryPid: string | undefined;
  const requestedTty = env.AGENT_OFFICE_BOSS_HERDR_TTY;
  return async () => {
    try {
      if (!tty) {
        const processes = await read('ps', ['-axo', 'pid=,tty=,command=']);
        const candidates = processes.split('\n').flatMap(line => {
          const match = /^\s*(\d+)\s+(\S+)\s+(.*)$/.exec(line);
          if (!match || !/^(?:ttys?\d+|pts\/\d+)$/.test(match[2])) return [];
          const words = match[3].trim().split(/\s+/);
          if (path.basename(words[0]) !== path.basename(source.file)) return [];
          const same = words.length === 1 ? source.session === 'default' :
            words.length === 3 && words[1] === '--session' && words[2] === source.session ||
            words.length === 4 && words[1] === 'session' && words[2] === 'attach' && words[3] === source.session;
          return same && (!requestedTty || requestedTty === `/dev/${match[2]}`) ? [{ tty: match[2], pid: match[1] }] : [];
        });
        // Multiple candidates: refuse rather than guess a different user's/client's geometry.
        if (candidates.length !== 1) return undefined;
        tty = `/dev/${candidates[0].tty}`; primaryPid = candidates[0].pid;
      }
      if (primaryPid && (await read('ps', ['-o', 'tty=', '-p', primaryPid])).trim() !== tty?.slice(5)) return undefined;
      if (!/^\/dev\/(?:ttys?\d+|pts\/\d+)$/.test(tty)) return undefined;
      const [rows, cols] = (await read('stty', [process.platform === 'darwin' ? '-f' : '-F', tty, 'size'])).trim().split(/\s+/).map(Number);
      return Number.isInteger(cols) && Number.isInteger(rows) && cols >= 40 && rows >= 10 && cols <= 1000 && rows <= 500 ? { cols, rows } : undefined;
    } catch { return undefined; }
  };
}
