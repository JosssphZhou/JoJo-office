// Local desktop credentials are independent of passwords, accounts and relay cookies.
import { createHash, randomBytes } from 'node:crypto';
import { lstatSync, mkdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { IncomingMessage } from 'node:http';
import type { Auth, Session } from '../auth.js';
import type { Ctx } from '../office/context.js';
import { isHerdr, localRequest } from '../herdr/mode.js';
import { parseCookies } from '../auth.js';

const active = new WeakMap<Auth, DesktopLogin>();
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
export const desktopLoginFile = (port: number) => path.join(os.homedir(), '.local/state/agent-office-desktop', `${port}.json`);
const TTL = 14 * 24 * 60 * 60_000;

class DesktopLogin {
  private tokenHash = '';
  private sessions = new Map<string, number>();
  readonly file: string;
  constructor(private ctx: Ctx) {
    this.file = desktopLoginFile(ctx.cfg.port);
    const dir = path.dirname(this.file);
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const st = lstatSync(dir);
    if (!st.isDirectory() || st.uid !== process.getuid?.() || (st.mode & 0o777) !== 0o700) throw new Error('unsafe desktop credential directory');
    this.rotate();
  }
  private rotate() {
    const token = randomBytes(32).toString('base64url');
    const tmp = `${this.file}.${randomBytes(8).toString('hex')}.tmp`;
    try {
      writeFileSync(tmp, JSON.stringify({ url: `http://127.0.0.1:${this.ctx.cfg.port}`, token }), { mode: 0o600, flag: 'wx' });
      renameSync(tmp, this.file);
      this.tokenHash = digest(token);
    } finally { try { unlinkSync(tmp); } catch { /* renamed or never created */ } }
  }
  exchange(token: string): string | undefined {
    if (!token || digest(token) !== this.tokenHash) return;
    // No await between checking, consuming and rotating: parallel uses cannot both succeed.
    this.tokenHash = '';
    this.rotate();
    const session = randomBytes(32).toString('base64url');
    for (const [hash, expiry] of this.sessions) if (expiry <= Date.now()) this.sessions.delete(hash);
    if (this.sessions.size >= 32) this.sessions.delete(this.sessions.keys().next().value!);
    this.sessions.set(digest(session), Date.now() + TTL);
    return session;
  }
  fromRequest(req: IncomingMessage): Session | undefined {
    if (!localRequest(req, this.ctx.cfg)) return;
    const token = parseCookies(req.headers.cookie)[`ao_session_${this.ctx.cfg.port}`];
    if (!token || (this.sessions.get(digest(token)) ?? 0) <= Date.now()) return;
    return { desktopName: this.ctx.features.king };
  }
  stop() {
    this.sessions.clear();
    this.tokenHash = '';
    try { unlinkSync(this.file); } catch { /* already gone */ }
  }
}

export function startDesktopLogin(ctx: Ctx): () => void {
  if (!isHerdr(ctx.cfg) || !ctx.features.king || ctx.cfg.host !== '127.0.0.1' || ctx.cfg.tls || ctx.cfg.trustProxy || process.env.AGENT_OFFICE_DESKTOP_LOGIN === '0') return () => {};
  let login: DesktopLogin;
  try { login = new DesktopLogin(ctx); }
  catch { console.warn('agent-office: desktop login unavailable; use the existing sign-in entrance'); return () => {}; }
  active.set(ctx.auth, login);
  return () => { active.delete(ctx.auth); login.stop(); };
}
export const desktopSession = (auth: Auth, req: IncomingMessage) => active.get(auth)?.fromRequest(req);
export const exchangeDesktopToken = (ctx: Ctx, token: string) => active.get(ctx.auth)?.exchange(token);
