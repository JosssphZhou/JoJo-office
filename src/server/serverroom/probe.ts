// Looking at the Windows box: one ssh, read-only (see REMOTE_SCRIPT in parse.ts).

import { execFile } from 'node:child_process';
import { REMOTE_SCRIPT } from './parse.js';

/** The ssh host (an entry of ~/.ssh/config) the Windows box is reached by. Empty, so no box to look at, unless AGENT_OFFICE_ROOM_HOST names one. */
export const roomHost = () => process.env.AGENT_OFFICE_ROOM_HOST || '';
/** The longest one look takes before it counts as failed (ms). */
const LOOK_TIMEOUT_MS = 15_000;

/** Runs the remote script and resolves with what it printed; rejects when ssh fails or takes too long. */
export function sshLook(): Promise<string> {
  const host = roomHost();
  if (!host) return Promise.reject(new Error('no machine room host: set AGENT_OFFICE_ROOM_HOST to look at one'));
  return new Promise((resolve, reject) => {
    execFile(
      'ssh',
      ['-T', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=8', host, REMOTE_SCRIPT],
      { timeout: LOOK_TIMEOUT_MS, killSignal: 'SIGKILL', maxBuffer: 1 << 20, encoding: 'utf8' },
      (err, stdout) => (err ? reject(err) : resolve(stdout)),
    );
  });
}
