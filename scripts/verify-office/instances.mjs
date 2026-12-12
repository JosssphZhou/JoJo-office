// Starting, checking and stopping the offices scripts/verify-office.mjs drives. Each one is registered
// in REGISTRY (one JSON file per port: pid, port, home, mode, log), and doctor and stop only ever act
// on what is registered there: they never look a process up by its name.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

export const ROOT = path.resolve(import.meta.dirname, '../..');
export const REGISTRY = path.join(os.tmpdir(), 'verify-office-instances');
const INSTANCE = path.join(ROOT, 'scripts/verify-office/instance.ts');
/** The ports a verify office may take: away from 4600 (dev), 4610 (the live office), 4650 (the plugin's), 4700-4760 (other browser checks). */
const PORTS = { from: 4770, to: 4799 };

const free = (port) => new Promise((resolve) => {
  const s = net.createServer().once('error', () => resolve(false)).once('listening', () => s.close(() => resolve(true)));
  s.listen(port, '127.0.0.1');
});

async function pickPort() {
  for (let p = PORTS.from; p <= PORTS.to; p++) if (!existsSync(entryFile(p)) && (await free(p))) return p;
  throw new Error(`没有空闲端口（${PORTS.from}-${PORTS.to}）；先运行 npm run verify -- stop --all`);
}

const entryFile = (port) => path.join(REGISTRY, `${port}.json`);
export const readEntry = (port) => {
  try { return JSON.parse(readFileSync(entryFile(port), 'utf8')); } catch { return undefined; }
};
export const entries = () => (existsSync(REGISTRY) ? readdirSync(REGISTRY).filter((f) => /^\d+\.json$/.test(f)).map((f) => readEntry(Number(f.slice(0, -5)))).filter(Boolean) : []);

/** The process listening on `port` on this machine, or undefined. lsof on a Mac, ss on Linux. */
export function listener(port) {
  try {
    const out = execFileSync('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-t'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    return Number(out.trim().split('\n')[0]) || undefined;
  } catch { /* none, or no lsof */ }
  try {
    const out = execFileSync('ss', ['-ltnpH', `sport = :${port}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    return Number(/pid=(\d+)/.exec(out)?.[1]) || undefined;
  } catch { return undefined; }
}

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const commandOf = (pid) => { try { return execFileSync('ps', ['-o', 'command=', '-p', String(pid)], { encoding: 'utf8' }).trim(); } catch { return ''; } };

/**
 * Starts an office with simulated data: `mode` herdr (simulated herdr panes, `workers` people over
 * `projects` project floors, each pane `screen` columns by rows, showing `look`) or visitor (the demo). Only PATH and runtime library paths go through, so no
 * AGENT_OFFICE_* setting of the real office reaches it, and its HOME is an empty folder of its own (see instanceEnv). Resolves once it answers, with its entry.
 */
/**
 * The environment an office started in `home` runs in: PATH and runtime libraries, and a HOME that is an empty
 * folder inside `home`. Every key the office looks for in your home folder (the Linear key file, gh's and
 * Claude's sign-ins) is missing there, and on a Mac so is the login keychain, which is found through HOME.
 */
export function instanceEnv(home) {
  const fakeHome = path.join(home, 'home');
  mkdirSync(fakeHome, { recursive: true, mode: 0o700 });
  return { PATH: process.env.PATH, HOME: fakeHome, ...(process.env.LD_LIBRARY_PATH ? { LD_LIBRARY_PATH: process.env.LD_LIBRARY_PATH } : {}) };
}

export async function startInstance({ mode = 'herdr', workers = 6, projects = 1, screen = [100, 30], look, features = {}, robot, titles, briefings, pin, waitingFirst, castle = false, expansion = false, dispatchEvents, dispatchTargets, merged } = {}) {
  const publicDir = path.join(ROOT, 'dist/public');
  if (!existsSync(path.join(publicDir, 'index.html'))) throw new Error('dist/public 不存在：先构建页面（npm run build:client）');
  mkdirSync(REGISTRY, { recursive: true });
  const port = await pickPort();
  const home = mkdtempSync(path.join(os.tmpdir(), 'verify-office-home-'));
  const log = path.join(home, 'office.log');
  const fd = openSync(log, 'a');
  const opts = { mode, port, home, publicDir, workers, projects, screen, look, features, robot, titles, briefings, pin, waitingFirst, castle, expansion, dispatchEvents, dispatchTargets, merged };
  const child = spawn(process.execPath, ['--import', 'tsx', INSTANCE, JSON.stringify(opts)], {
    cwd: ROOT,
    env: instanceEnv(home),
    detached: true,
    stdio: ['ignore', fd, fd],
  });
  child.unref();
  const entry = { port, pid: child.pid, home, log, mode, workers, projects, features, robot, titles, briefings, pin, waitingFirst: waitingFirst && (waitingFirst.real ? 'jev' : `${waitingFirst.pick}:${waitingFirst.confidence}`), dispatchEvents, dispatchTargets, merged, startedAt: new Date().toISOString(), base: `http://127.0.0.1:${port}` };
  writeFileSync(entryFile(port), JSON.stringify(entry, null, 2));
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    if (readFileSync(log, 'utf8').includes('VERIFY-OFFICE-READY')) return entry;
    if (!alive(child.pid)) break;
    await new Promise((r) => setTimeout(r, 300));
  }
  const tail = readFileSync(log, 'utf8').split('\n').slice(-15).join('\n');
  await stopInstance(port);
  throw new Error(`办公室没有起来：\n${tail}`);
}

/**
 * Stops the registered office on `port`: SIGTERM to its own pid (SIGKILL after 5 s), then removes its
 * home folder and its entry. Evidence folders are never under a home, so they stay. Returns what it saw.
 */
export async function stopInstance(port) {
  const e = readEntry(port);
  if (!e) return { port, registered: false };
  if (alive(e.pid) && commandOf(e.pid).includes('instance.ts')) {
    try { process.kill(-e.pid, 'SIGTERM'); } catch { try { process.kill(e.pid, 'SIGTERM'); } catch { /* gone */ } }
    for (let i = 0; i < 50 && alive(e.pid); i++) await new Promise((r) => setTimeout(r, 100));
    if (alive(e.pid)) try { process.kill(-e.pid, 'SIGKILL'); } catch { try { process.kill(e.pid, 'SIGKILL'); } catch { /* gone */ } }
  }
  if (e.home && path.basename(e.home).startsWith('verify-office-home-')) rmSync(e.home, { recursive: true, force: true });
  rmSync(entryFile(port), { force: true });
  return { port, registered: true, processGone: !alive(e.pid), portFree: !listener(port), homeRemoved: !existsSync(e.home) };
}

/**
 * The read-only check before driving an office: is it ours (registered, its pid alive and running our
 * instance.ts with its home), is the port ours (the pid listening on it is that pid), does it answer.
 * The page check (does the page load without errors) is the browser's: see drive.mjs pageCheck.
 */
export async function doctorInstance(port) {
  const e = readEntry(port);
  const checks = [];
  const check = (name, ok, detail) => checks.push({ name, ok: !!ok, detail });
  check('登记表里有这个实例', e, e ? entryFile(port) : `没有 ${entryFile(port)}`);
  if (!e) return { ok: false, checks };
  const cmd = commandOf(e.pid);
  check('实例是我们起的', alive(e.pid) && cmd.includes('instance.ts') && cmd.includes(e.home), `pid ${e.pid}：${cmd.slice(0, 160) || '进程不在'}`);
  const owner = listener(port);
  check('端口是我们的', owner === e.pid, `监听 ${port} 的进程：${owner ?? '没有'}，登记的进程：${e.pid}`);
  let status = 0;
  try { status = (await fetch(`${e.base}/`)).status; } catch (err) { status = String(err.message); }
  check('首页能打开', status === 200, `GET ${e.base}/ → ${status}`);
  return { ok: checks.every((c) => c.ok), entry: e, checks };
}
