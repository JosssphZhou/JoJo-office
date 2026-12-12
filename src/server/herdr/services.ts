// The web servers started in a herdr floor's project folders (npm run dev, python -m http.server, ...),
// for the Services board on the wall and the ☰ menu's Services window. A herdr pane isn't a process the
// office started, and herdr gives no process number for it, so a server is credited by where it runs:
// the process listening on a TCP port whose working directory belongs to a floor's project (its main
// checkout or any worktree of it, which is the same shared git folder as the floor's own, see
// herdr/projects.ts) is that floor's. Servers outside every project, the office itself and the agents'
// own ports are left out. Read only: it lists processes and asks a port for its front page, and nothing
// is relayed, killed or run on anyone's behalf (`lookup` is empty, so no service tunnel opens).
import path from 'node:path';
import type { ServiceInfo } from '../../shared/protocol.js';
import type { Floor } from '../floor.js';
import type { Ctx } from '../office/context.js';
import { herdrSource } from '../herdr.js';
import { cwds, inside, listeners, NOISE, probe, processes, type ServiceSource } from '../services.js';
import { ProjectFloors, projectRoot, repository } from './projects.js';

const SCAN_MS = 5000;
/** A list this fresh is served as it is: GET /api/services and the board never make a scan of their own. */
const FRESH_MS = 3000;
/** A folder's project, and a folder that is in none, are remembered this long. */
const WHERE_MS = 30_000;
const NOT_WHERE_MS = 10_000;
/** Where the operating system starts handing out ports nobody asked for. */
const EPHEMERAL = 49152;

/** Programs run through an interpreter: the command shown is the script, which says more than "node". */
const RUNNERS = /^(?:node|nodejs|bun|deno|tsx|ts-node)$/i;
const OTHER_INTERPRETERS = /^(?:python[\d.]*|ruby|php|perl|java|uv|uvx|npx)$/i;
/** Flags that take the next word with them, which is not the script. */
const TAKES_VALUE = new Set(['-r', '--require', '--import', '--loader', '--experimental-loader', '--env-file', '--conditions', '-C']);
/** Code or text on the command line itself, which may hold anything. */
const INLINE_CODE = new Set(['-e', '-p', '-c', '--eval', '--print']);
const SAFE_WORD = /^[\w.@+-]{1,60}$/;
/** The agents' own listeners (their IDE and OAuth ports) and the browsers they drive are not servers someone built. */
const NOT_SERVERS = new Set(['claude', 'codex', 'pi', 'agent-browser', 'ssh', 'herdr']);

/**
 * The program and, for an interpreter, the script it runs: "node /x/node_modules/.bin/vite --port 5173
 * --token=abc" is "vite", "python3 -m http.server 8000" is "python3 -m http.server". Everything after
 * them is dropped, because arguments are where keys and tokens get passed.
 */
export function commandName(args: string): string {
  const words = args.trim().split(/\s+/).filter(Boolean);
  const base = (w: string) => path.basename(w.replace(/^["']+|["']+$/g, ''));
  const prog = base(words[0] ?? '');
  const runner = RUNNERS.test(prog);
  if (!runner && !OTHER_INTERPRETERS.test(prog)) return SAFE_WORD.test(prog) ? prog : '';
  for (let i = 1; i < words.length; i++) {
    const w = words[i];
    if (INLINE_CODE.has(w)) break;
    if (w === '-m' && /^[\w.]{1,60}$/.test(words[i + 1] ?? '')) return `${prog} -m ${words[i + 1]}`;
    if (i === 1 && /^(?:run|exec|x)$/.test(w)) continue;
    if (w.startsWith('-')) {
      if (TAKES_VALUE.has(w)) i++;
      continue;
    }
    const script = base(w);
    if (!SAFE_WORD.test(script)) break;
    return runner ? script : `${prog} ${script}`;
  }
  return SAFE_WORD.test(prog) ? prog : '';
}

interface Tracked {
  info: ServiceInfo;
  /** Whether it answered HTTP; only those are published. */
  http: boolean;
  probedAt: number;
  probes: number;
  probing: boolean;
}

export interface FloorGit {
  id: string;
  /** The project's shared git folder, as herdr/projects.ts has it. */
  git: string;
}

export interface HerdrServicesDeps {
  floors(): FloorGit[];
  /** Whether anyone is looking: with nobody connected the timer doesn't scan. */
  watched(): boolean;
  /** The office's own port, which is never listed. */
  officePort: number;
  onChange(items: ServiceInfo[]): void;
  projectsFile?: string;
}

export class HerdrServices implements ServiceSource {
  private tracked = new Map<number, Tracked>();
  private where = new Map<string, { until: number; key?: string }>();
  private projects: ProjectFloors;
  private timer?: NodeJS.Timeout;
  private scanning?: Promise<void>;
  private scannedAt = 0;
  private published = '[]';

  constructor(private deps: HerdrServicesDeps) {
    this.projects = new ProjectFloors(deps.projectsFile);
  }

  start() {
    void this.scan();
    this.timer = setInterval(() => {
      if (this.deps.watched()) void this.scan();
    }, SCAN_MS);
  }

  stop() {
    clearInterval(this.timer);
  }

  list(): ServiceInfo[] {
    return [...this.tracked.values()].filter((t) => t.http).map((t) => t.info).sort((a, b) => a.port - b.port);
  }

  /** Nothing is relayed to a server from a herdr office, so no port is known to it. */
  lookup(): undefined {
    return undefined;
  }

  /** Looks again unless the last look is fresh. Servers that came and went since then show up on the next one. */
  scan(): Promise<void> {
    if (this.scanning) return this.scanning;
    if (Date.now() - this.scannedAt < FRESH_MS) return Promise.resolve();
    this.scanning = this.scanOnce()
      .catch((err) => console.error('services scan failed:', err))
      .finally(() => {
        this.scannedAt = Date.now();
        this.scanning = undefined;
      });
    return this.scanning;
  }

  /** The floor whose project this folder is in (any checkout or worktree of it), if any. */
  private async floorOf(cwd: string, floors: FloorGit[]): Promise<FloorGit | undefined> {
    let known = this.where.get(cwd);
    if (!known || known.until < Date.now()) {
      const common = await repository(cwd);
      const key = common && (await this.projects.keyOf(common));
      known = { until: Date.now() + (key ? WHERE_MS : NOT_WHERE_MS), key };
      this.where.set(cwd, known);
    }
    return known.key ? floors.find((f) => f.git === known!.key) : undefined;
  }

  private async scanOnce() {
    const floors = this.deps.floors();
    if (!floors.length) return this.settle(new Map());
    const [ls, procs] = await Promise.all([listeners(), processes()]);
    // A machine always listens on something, so an empty answer is lsof timing out: keep what the last look found.
    if (!ls.length) return;
    // One entry per port; prefer a loopback address to connect to.
    const ports = new Map<number, (typeof ls)[number]>();
    for (const l of ls) {
      if (l.pid === process.pid || l.port === this.deps.officePort) continue;
      const args = procs.get(l.pid)?.args ?? '';
      if (NOISE.test(args) || NOT_SERVERS.has(commandName(args))) continue;
      const cur = ports.get(l.port);
      if (!cur || (l.host === '127.0.0.1' && cur.host !== '127.0.0.1')) ports.set(l.port, l);
    }
    // A server's own helper ports (an inspector, a hot-reload socket) are picked from the ephemeral range: not rows of their own.
    const named = new Set([...ports.values()].filter((l) => l.port < EPHEMERAL).map((l) => l.pid));
    for (const [port, l] of ports) if (port >= EPHEMERAL && named.has(l.pid)) ports.delete(port);
    const dirs = await cwds([...new Set([...ports.values()].map((l) => l.pid))]);
    const found = new Map<number, { l: (typeof ls)[number]; floor: FloorGit; cwd: string; args: string }>();
    for (const l of ports.values()) {
      const cwd = dirs.get(l.pid);
      if (!cwd || !path.isAbsolute(cwd) || cwd === '/') continue;
      const floor = await this.floorOf(cwd, floors);
      if (floor) found.set(l.port, { l, floor, cwd, args: procs.get(l.pid)?.args ?? '' });
    }
    for (const dir of this.where.keys()) if (this.where.get(dir)!.until < Date.now() - WHERE_MS) this.where.delete(dir);
    this.settle(found);
  }

  private settle(found: Map<number, { l: { host: string; pid: number; port: number }; floor: FloorGit; cwd: string; args: string }>) {
    const now = Date.now();
    for (const port of this.tracked.keys()) if (!found.has(port)) this.tracked.delete(port);
    for (const [port, f] of found) {
      const root = projectRoot(f.floor.git);
      const folder = root && inside(root, f.cwd) ? path.relative(root, f.cwd) : path.basename(f.cwd);
      const fresh = { host: f.l.host, pid: f.l.pid, command: commandName(f.args) || '?', cwd: folder, floor: f.floor.id, workerId: '', since: now };
      let t = this.tracked.get(port);
      if (!t) {
        t = { info: { port, ...fresh }, http: false, probedAt: 0, probes: 0, probing: false };
        this.tracked.set(port, t);
      } else if (t.info.pid !== f.l.pid) {
        // Restarted on the same port (a dev server reloading its config): same row, fresh look.
        Object.assign(t.info, fresh);
        t.probedAt = 0;
        t.probes = 0;
      }
      t.info.cwd = fresh.cwd;
      t.info.floor = fresh.floor;
      this.maybeProbe(t, now);
    }
    this.publish();
  }

  /** New servers get asked for their front page right away and again while they boot; known web servers now and then for their title. */
  private maybeProbe(t: Tracked, now: number) {
    if (t.probing) return;
    const wait = t.http ? 60_000 : t.probes < 8 ? 3000 * 2 ** Math.max(0, t.probes - 2) : 5 * 60_000;
    if (now - t.probedAt < wait) return;
    t.probing = true;
    t.probedAt = now;
    t.probes++;
    void probe(t.info.host, t.info.port).then((r) => {
      t.probing = false;
      if (this.tracked.get(t.info.port) !== t) return;
      t.http = r.ok;
      if (r.ok) t.info.title = r.title;
      this.publish();
    });
  }

  private publish() {
    const items = this.list();
    const json = JSON.stringify(items);
    if (json === this.published) return;
    this.published = json;
    this.deps.onChange(items);
  }
}

/** The herdr office's list of servers: its floors are the herdr projects, found by their shared git folders. */
export function herdrServices(ctx: Ctx, onChange: (items: ServiceInfo[]) => void): HerdrServices {
  const floors = (): FloorGit[] =>
    [...ctx.floors.values()].flatMap((f: Floor) => {
      const git = f.def.addedBy === 'herdr' ? herdrSource(ctx).project(f.id)?.git : undefined;
      return git ? [{ id: f.id, git }] : [];
    });
  return new HerdrServices({ floors, watched: () => ctx.clients.size > 0, officePort: ctx.cfg.port, onChange });
}
