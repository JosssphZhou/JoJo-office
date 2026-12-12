// Only look for credentials when the user opts into the integration. In order: the LINEAR_API_KEY
// environment variable, the file ~/.config/agent-office/linear-api-key (it has to be readable by you
// alone), and on macOS the login keychain item `linear-api-key`.
import { execFile } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface KeyEnv {
  env?: NodeJS.ProcessEnv;
  file?: string;
  platform?: NodeJS.Platform;
  /** Asks the keychain for the item; undefined when there is none. */
  keychain?: (service: string) => Promise<string | undefined>;
}

/** The last four characters, for logs: all anyone gets to see of a key. */
export const tail4 = (key: string) => `…${key.slice(-4)}`;

const clean = (s: string | undefined) => {
  const k = (s ?? '').trim();
  return /^[\x21-\x7e]{16,200}$/.test(k) ? k : undefined;
};

function fromKeychain(service: string): Promise<string | undefined> {
  return new Promise((resolve) => {
    execFile('/usr/bin/security', ['find-generic-password', '-a', os.userInfo().username, '-s', service, '-w'], { timeout: 5000 }, (err, out) => resolve(err ? undefined : out));
  });
}

/** The key and where it came from, or undefined when this machine has none. */
export async function findKey(o: KeyEnv = {}): Promise<{ key: string; from: string } | undefined> {
  const env = o.env ?? process.env;
  if (env.AGENT_OFFICE_LINEAR !== '1') return undefined;
  const fromEnv = clean(env.LINEAR_API_KEY);
  if (fromEnv) return { key: fromEnv, from: 'LINEAR_API_KEY' };
  const file = o.file ?? path.join(os.homedir(), '.config/agent-office/linear-api-key');
  try {
    if (statSync(file).mode & 0o077) console.warn(`agent-office: ${file} can be read by others; not using it (chmod 600 it)`);
    else {
      const k = clean(readFileSync(file, 'utf8'));
      if (k) return { key: k, from: file };
    }
  } catch {
    // no such file
  }
  if ((o.platform ?? process.platform) === 'darwin') {
    const service = env.AGENT_OFFICE_LINEAR_KEYCHAIN || 'linear-api-key';
    const k = clean(await (o.keychain ?? fromKeychain)(service));
    if (k) return { key: k, from: `keychain ${service}` };
  }
  return undefined;
}
