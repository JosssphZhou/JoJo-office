// The castle's long tables (shared/castle.ts): the employees in herdr on the boss's other machines, read
// with `herdr --machine <label> agent list` on a timer of their own, so a machine that's slow or gone never
// holds up the floors' own poll. Read-only: their ids are namespaced by machine and they're kept out of the
// herdr source's own panes, so nothing that types into or jumps to a pane can ever reach one (a remote pane's
// id looks just like a local one's). A machine that doesn't answer leaves its side of the hall empty.

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { REMOTE_PREFIX, type CastleMachine } from '../../shared/castle.js';
import type { WorkerInfo } from '../../shared/protocol.js';
import { chineseLabel } from './head-name.js';
import { parseLists, providerOf, statusOf, type HerdrAgent } from './mapping.js';
import { titleStandIn, titleTopic } from './naming.js';
import { configured } from './projects.js';

/** How often each machine is read, and how long one read may take. */
const POLL_MS = 30_000;
const COLORS: Record<string, string> = { claude: '#e8875f', codex: '#3fc28f', pi: '#9b7cff', grok: '#4d9de0' };

/** A machine to read, and where its people sit. */
export interface MachineSpec {
  /** Its herdr machine label or id. */
  label: string;
  flag: string;
  side: 'east' | 'west';
}

/**
 * Which machines: AGENT_OFFICE_CASTLE_MACHINES as `label=flag` pairs split by `;`, east first, then west
 * (`windows=Windows;MacBook Air=Air`). Without it, the first two saved in `herdr machine list` that are on.
 */
export async function machineSpecs(read: (args: string[]) => Promise<string>, env = process.env.AGENT_OFFICE_CASTLE_MACHINES): Promise<MachineSpec[]> {
  const sides = ['east', 'west'] as const;
  if (env !== undefined) {
    return env.split(';').map((s) => s.trim()).filter(Boolean).slice(0, 2).map((s, i) => {
      const [label, flag] = s.split('=');
      return { label: label.trim(), flag: (flag ?? label).trim().slice(0, 12), side: sides[i] };
    });
  }
  const out = await read(['machine', 'list']);
  return out.split('\n').map((l) => l.split('\t')).filter((c) => c.length >= 5 && c[4].trim() === 'enabled').slice(0, 2).map((c, i) => ({ label: c[1], flag: c[1].slice(0, 12), side: sides[i] }));
}

/** The project a remote pane is helping: its folder under projects/, matched to the project table's repositories by name. */
export function projectOf(cwd: string | undefined, table: { name: string; repos: string[] }[]): string | undefined {
  const folder = /\/projects\/([^/]+)/.exec(cwd ?? '')?.[1]?.replace(/\.noindex$/, '').replace(/-worktrees$/, '');
  if (!folder) return undefined;
  const hit = table.find((p) => p.repos.some((r) => {
    const base = path.basename(r);
    return folder === base || folder.startsWith(base + '-');
  }));
  return hit?.name ?? folder;
}

/** One remote pane as a worker at the castle's tables (its seat is given by the castle). */
export function remoteWorker(m: MachineSpec, a: HerdrAgent, tabs: ReadonlyMap<string, string>, project: string | undefined): WorkerInfo {
  const title = (a.terminal_title_stripped ?? '').trim();
  const tab = tabs.get(a.tab_id ?? '');
  const task = chineseLabel(a.display_agent) ?? chineseLabel(tab) ?? titleTopic(title) ?? titleStandIn(title) ?? a.name ?? '';
  const status = statusOf(a.agent_status);
  return {
    id: `${REMOTE_PREFIX}${m.side}-${(a.pane_id ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    kind: 'agent',
    provider: providerOf(a),
    deskId: '',
    name: a.name || tab || title || a.pane_id,
    color: COLORS[a.agent ?? ''] ?? '#adb5bd',
    status,
    acked: status !== 'needs_input',
    createdBy: 'herdr',
    createdAt: 0,
    cols: 0,
    rows: 0,
    viewers: [],
    viewerIds: [],
    title,
    headLabel: { name: project ?? m.flag, task, fixed: true },
  };
}

function tabLabelsOf(out: string): Map<string, string> {
  try {
    const tabs = JSON.parse(out)?.result?.tabs;
    return new Map(Array.isArray(tabs) ? tabs.filter((t) => typeof t?.tab_id === 'string' && typeof t?.label === 'string').map((t) => [t.tab_id, t.label]) : []);
  } catch {
    return new Map();
  }
}

/** Reads the other machines, each on its own, and says when what they show changed. */
export class CastleMachines {
  private specs: MachineSpec[] = [];
  private people = new Map<string, WorkerInfo[]>();
  private online = new Map<string, boolean>();
  private timer?: NodeJS.Timeout;
  private stopped = false;
  private reading = new Set<string>();

  constructor(
    private read: (args: string[]) => Promise<string>,
    private changed: () => void,
    private projectsFile = process.env.AGENT_OFFICE_PROJECTS_TOML || '',
    private pollMs = POLL_MS,
  ) {}

  async start() {
    this.specs = await machineSpecs(this.read).catch(() => []);
    if (this.stopped || !this.specs.length) return;
    this.tick();
    this.timer = setInterval(() => this.tick(), this.pollMs);
    this.timer.unref?.();
  }

  stop() {
    this.stopped = true;
    clearInterval(this.timer);
  }

  /** Each machine's flag, side and whether it answered. */
  machines(): CastleMachine[] {
    return this.specs.map((m) => ({ flag: m.flag, side: m.side, online: this.online.get(m.label) ?? false }));
  }

  /** Everyone at the tables, with the side each sits on. */
  workers(): { side: 'east' | 'west'; info: WorkerInfo }[] {
    return this.specs.flatMap((m) => (this.people.get(m.label) ?? []).map((info) => ({ side: m.side, info })));
  }

  private tick() {
    for (const m of this.specs) if (!this.reading.has(m.label)) void this.poll(m);
  }

  private async poll(m: MachineSpec) {
    this.reading.add(m.label);
    try {
      const [agentsOut, tabsOut, table] = await Promise.all([
        this.read(['--machine', m.label, 'agent', 'list']),
        this.read(['--machine', m.label, 'tab', 'list']),
        this.projectsFile ? readFile(this.projectsFile, 'utf8').then(configured, () => []) : Promise.resolve([]),
      ]);
      if (this.stopped) return;
      let agents: HerdrAgent[] | undefined;
      try {
        agents = agentsOut ? parseLists(agentsOut, '{"result":{"workspaces":[]}}').agents : undefined;
      } catch {
        agents = undefined;
      }
      const tabs = tabLabelsOf(tabsOut);
      const next = agents ? agents.filter((a) => a.agent).map((a) => remoteWorker(m, a, tabs, projectOf(a.foreground_cwd || a.cwd, table))) : [];
      const was = JSON.stringify([this.online.get(m.label), this.people.get(m.label) ?? []]);
      this.online.set(m.label, !!agents);
      this.people.set(m.label, next);
      if (JSON.stringify([!!agents, next]) !== was) this.changed();
    } finally {
      this.reading.delete(m.label);
    }
  }
}
