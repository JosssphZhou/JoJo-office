import { mkdirSync, readFileSync, renameSync, writeFileSync, rmSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import type { AwayStatus } from '../../shared/away.js';

export function readStatus(file: string): AwayStatus | undefined {
  let text: string;
  try { text = readFileSync(file, 'utf8'); }
  catch (err) { if ((err as NodeJS.ErrnoException).code === 'ENOENT') return; throw err; }
  const s = JSON.parse(text);
  if (!s || !['here', 'smoke', 'out', 'ride', 'idle'].includes(s.state) ||
    !Number.isFinite(s.since) || s.since < 0 || !['office', 'idle'].includes(s.source) ||
    !(s.until === null || (Number.isFinite(s.until) && s.until >= s.since)) ||
    (s.state === 'here' && s.until !== null)) throw new Error('Invalid away status file; left unchanged');
  return { state: s.state, since: s.since, until: s.until, source: s.source };
}

export function writeStatus(file: string, status: AwayStatus): void {
  mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temp, JSON.stringify(status) + '\n', { mode: 0o600, flag: 'wx' });
    renameSync(temp, file);
  } finally { rmSync(temp, { force: true }); }
}
