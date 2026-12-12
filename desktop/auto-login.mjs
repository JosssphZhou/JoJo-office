// Runs only in the main process. Credentials never enter the renderer or a URL.
import { constants } from 'node:fs';
import { open, lstat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { OFFICE } from './security.mjs';

export async function autoLogin(session) {
  try {
    const url = new URL(OFFICE);
    if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1') return;
    const file = path.join(os.homedir(), '.local/state/agent-office-desktop', `${url.port}.json`);
    const dir = await lstat(path.dirname(file));
    if (!dir.isDirectory() || dir.uid !== process.getuid?.() || (dir.mode & 0o777) !== 0o700) return;
    const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW);
    let credential;
    try {
      const st = await handle.stat();
      if (!st.isFile() || st.uid !== process.getuid?.() || (st.mode & 0o777) !== 0o600 || st.nlink !== 1 || st.size > 1024) return;
      credential = JSON.parse(await handle.readFile('utf8'));
    } finally { await handle.close(); }
    if (credential.url !== OFFICE || !/^[\w-]{43}$/.test(credential.token)) return;
    const response = await session.fetch(`${OFFICE}/desktop-login`, {
      method: 'POST', headers: { origin: OFFICE, 'content-type': 'application/json' },
      body: JSON.stringify({ token: credential.token }), credentials: 'include', redirect: 'error',
      signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) return;
    await session.cookies.flushStore();
  } catch { /* Keep the office's normal observer/sign-in behavior; never log credentials. */ }
}
