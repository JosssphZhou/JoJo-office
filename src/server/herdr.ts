import { LiveTerminals } from './live-terminal/index.js';
import { ROOF } from '../shared/rooftop.js';
import { updateBossStaff } from './boss-queue/index.js';
import type { Observe } from './live-terminal/observe.js';
import type { PtySize } from './live-terminal/size.js';
import type { Control } from './live-terminal/control.js';
// The herdr source: the office as a window on the agents already running in herdr panes, rather than
// ones it starts itself. Turned on with AGENT_OFFICE_HERDR=1.
//
// Every 2 s it reads `herdr agent list` and `herdr workspace list`. Git identity groups tasks into
// project floors; unnamed panes sit on 其他 with those outside any repository, and floor one, the
// lobby, seats nobody (herdr/projects.ts). Each agent pane is a worker at a desk:
// its name (and, over its head, a line of Chinese about what it's on: see herdr/naming.ts), which
// agent it is (Claude, Codex, pi), its status and what its terminal title says it's on. Its laptop
// shows the pane's last lines (`herdr pane read`). The office only acts on herdr in two ways, both
// from the staff card (herdr/desk.ts): bringing a pane to the front, and typing the boss's reply into
// the pane of an employee who is waiting for one. These workers live here, not in the floor's
// WorkerManager, which would try to start a terminal for each; they reach browsers through the same
// messages its workers do.

import { execFile } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import headless from '@xterm/headless';
import type { Floor } from './floor.js';
import type { Ctx } from './office/context.js';
import { arrange, isManager, kindOf, mapSeats, tabLabels } from './herdr/seating.js';
import type { StaffCard, StaffDocReply, StaffDoc, TerminalHit, WorkerInfo } from '../shared/protocol.js';
import { mainPaneForNaming, paneName } from './herdr/pane-name.js';
import type { BotTask } from '../shared/boardbots.js';
import { snapshotScreen } from './workers/terminal.js';

import { jump as deskJump, readCard, reply as deskReply, cleanReply, type DeskHost } from './herdr/desk.js';
import { HeadLabels } from './herdr/head-labels.js';
import { IssueTitles, issueSight, type ReadIssue } from './herdr/issue-titles.js';
import { chineseLabel } from './herdr/head-name.js';
import { Namer, temporaryName, titleStandIn, titleTopic, type NameFn } from './herdr/naming.js';
import { tailCommand } from './herdr/commands.js';
import { askingOf } from './herdr/asking.js';
import { parseLists, idOf, collisionId, providerOf, statusOf, type HerdrAgent } from './herdr/mapping.js';
import { herdrBin } from './herdr/bin.js';
import { PaneSearch } from './herdr/search.js';
export { statusOf } from './herdr/mapping.js';
import { Dispatcher } from './herdr/dispatcher.js';
export { readDispatches } from './herdr/dispatches.js';
import { StaffDetailsSource, type DetailsOptions } from './herdr/deliverables.js';
import { startCelebrations } from './herdr/celebrations.js';
import { DeskPrs, cachedBranchOf, robotPulls, type DeskPrDeps, type Desk } from './herdr/pr-desk.js';
import { MeetingRoom, roomOptionsFromEnv, type RoomOptions } from './herdr/meeting-room.js';
import { GrillRoom, type GrillOptions } from './herdr/grill-room.js';
import { grillHeadLabels, isGrillName } from '../shared/grill-room.js';
import { ProjectFloors, LOBBY, OTHER, type ProjectFloor } from './herdr/projects.js';
import { isHerdr } from './herdr/mode.js';
import { keptOnClose, releaseOnReturn } from './herdr/kept.js';
import { startOwl, type OwlOptions } from './owl/index.js';
import { mainPanePicker } from './herdr/main-pane-picker.js';
import { mainPaneSender, type MainPaneSender } from './herdr/main-pane.js';
import { letterPoster } from './herdr/mailbox.js';
import type { MailboxReply } from '../shared/mailbox.js';
import type { OwlView } from '../shared/protocol/owl.js';
import { CastleRoom } from './herdr/castle.js';
import { CASTLE_FLOOR } from '../shared/castle.js';
import { diceTable } from '../shared/dice.js';
import { gachaTable } from '../shared/gacha.js';
import { photoTable } from '../shared/photo-booth.js';
import { bossCornerTable } from '../shared/boss-corner.js';
const POLL_MS = 2000;
/** How often a busy worker's laptop is read again; a quiet one's, less often. */
const BUSY_SCREEN_MS = 2000;
const QUIET_SCREEN_MS = 12_000;
/** How long a worker that just finished keeps jumping for joy before it settles. */
const CHEER_MS = 4000;
const SCREEN_COLS = 240;
const SCREEN_ROWS = 48;
/** How much of a waiting employee's pane is read to find his question, and how long before a pane that showed none is read again. */
const ASK_LINES = 40;
const ASK_RETRY_MS = 4000;
export const ALL_FLOOR = 'herdr-all';
/** A dispatcher's log with one `dispatch` line per task it sends an agent (the dispatcher machine spins on each). Empty, so off, unless AGENT_OFFICE_DISPATCH_EVENTS names the file (AGENT_OFFICE_JEV_EVENTS, its earlier name, still works). */
const DISPATCH_EVENTS = process.env.AGENT_OFFICE_DISPATCH_EVENTS || process.env.AGENT_OFFICE_JEV_EVENTS || '';
const COLORS: Record<string, string> = { claude: '#e8875f', codex: '#3fc28f', pi: '#9b7cff', grok: '#4d9de0' };
/** One herdr pane, as the office shows it: the worker, its laptop's terminal, and where it sits. */
interface Entry {
  info: WorkerInfo;
  paneId: string;
  workspace: string;
  project: string;
  tabId?: string;
  term: InstanceType<typeof headless.Terminal>;
  /** Rows last sent, per floor it's on (see snapshotScreen). */
  frame: ReturnType<typeof snapshotScreen>;
  readAt: number;
  text?: string;
  reading: boolean;
  cheerTimer?: NodeJS.Timeout;
  /** The desk it has on each floor it's on. */
  desks: Map<string, string>;
  /** Until when its hand stays down after a reply (ms since the epoch). */
  handDownUntil?: number;
  /** Its herdr agent name ('' for every unnamed pane). */
  origName: string;
  /** Where his question is looked for: the state he was in when it was last read (herdr's state_change_seq), when, and whether a read is out. */
  askSeq?: number;
  askAt?: number;
  askReading?: boolean;
  /** An engineering manager: it sits at the head of the table (herdr/seating.ts). */
  manager: boolean;
  /** The main conversation, shown as the owl in the loft rather than at a desk (server/owl). */
  owl?: boolean;
}

export interface HerdrSource {
  sendToMainPane: MainPaneSender;
  stop(): void;
  refresh(): Promise<void>;
  counts(floor: Floor): Partial<import('../shared/protocol.js').FloorInfo>;
  snapshot(id: string): { data: string; cols: number; rows: number } | undefined;
  /** The herdr workers on `floor`, for whoever arrives there. */
  workers(floor: Floor | undefined): WorkerInfo[];
  /** Their laptops' screens, for whoever arrives there. */
  screens(floor: Floor | undefined): { workerId: string; frame: NonNullable<ReturnType<typeof snapshotScreen>> }[];
  /** What a worker's staff card shows (undefined when he's gone). */
  card(workerId: string): Promise<StaffCard | undefined>;
  /** The text of one of a worker's task files, for its staff card (herdr/deliverables.ts). */
  document(workerId: string, token: string, which: StaffDoc): Promise<StaffDocReply>;
  /** The lines of the terminals of the workers on `floor` holding `needle` (a searchKey), read from their panes (herdr/search.ts). */
  search(floor: Floor | undefined, needle: string): Promise<{ hits: TerminalHit[]; more: boolean }>;
  /** The project a floor is, as the last poll grouped the panes (undefined for a floor herdr doesn't make). */
  project(floorId: string): ProjectFloor | undefined;
  /** The tasks registered for the workers on a floor, and whether the office is told where tasks are registered at all (herdr/deliverables.ts). */
  tasks(floorId: string): { configured: boolean; tasks: BotTask[] };
  /** Brings a worker's pane to the front in herdr. */
  jump(workerId: string): Promise<{ ok: boolean; error?: string }>;
  /** Types the boss's reply into the pane of a worker who is waiting for one. */
  reply(workerId: string, text: string): Promise<{ ok: boolean; error?: string }>;
  /** Types a letter from the letter slot into the main conversation's pane, and sends the owl to fetch it from `floor` (herdr/mailbox.ts). */
  post(text: unknown, floor: string): Promise<MailboxReply>;
  /** The owl and its errand (null while it's off or there's no main conversation). */
  owl(): OwlView | null;
  /** The main conversation's worker id while the owl stands for it: its card opens from any floor. */
  owlId(): string | undefined;
  /** The castle under the building (herdr/castle.ts). */
  castle(): CastleRoom | undefined;
}

const NONE: HerdrSource = { sendToMainPane: async () => ({ ok: false, error: 'nomain' }), stop() {}, refresh: async () => {}, counts: () => ({}), snapshot: () => undefined, workers: () => [], screens: () => [], search: async () => ({ hits: [], more: false }), card: async () => undefined, project: () => undefined, tasks: () => ({ configured: false, tasks: [] }), document: async () => ({ error: 'stale' }), jump: async () => ({ ok: false }), reply: async () => ({ ok: false }), post: async () => ({ ok: false, error: 'nomain' }), owl: () => null, owlId: () => undefined, castle: () => undefined };
const active = new WeakMap<Ctx, HerdrSource>();
/** The running herdr source (one that shows nothing while it's off). */
export const herdrSource = (ctx: Ctx): HerdrSource => active.get(ctx) ?? NONE;

function run(args: string[]): Promise<string> {
  return new Promise((resolve) => {
    execFile(herdrBin(), args, { timeout: 5000, maxBuffer: 8 << 20 }, (err, stdout) => resolve(err ? '' : stdout));
  });
}

/** Runs a herdr command that changes something, and says whether it worked (see herdr/commands.ts). */
function act(args: string[]): Promise<{ ok: boolean; out: string }> {
  return new Promise((resolve) => {
    execFile(herdrBin(), args, { timeout: 8000, maxBuffer: 1 << 20 }, (err, stdout) => resolve({ ok: !err, out: stdout }));
  });
}

/** How long after a reply the employee's hand stays down, whatever herdr still says: it takes herdr a moment to notice. */
const HAND_DOWN_MS = 8000;

export async function startHerdr(ctx: Ctx, options: { observe?: Observe; size?: PtySize; control?: Control; run?: (args: string[]) => Promise<string>; act?: DeskHost['act']; sleep?: DeskHost['sleep']; namer?: NameFn | null; pollMs?: number; eventsFile?: string; projectsFile?: string; details?: DetailsOptions; room?: RoomOptions; grill?: GrillOptions & { lobby?: string }; owl?: OwlOptions; pulls?: DeskPrDeps['pulls']; branchOf?: DeskPrDeps['branchOf']; readIssue?: ReadIssue } = {}): Promise<HerdrSource> {
  if (!isHerdr(ctx.cfg)) return NONE;
  const read = options.run ?? run;
  const root = path.join(ctx.cfg.dataDir, 'herdr');
  const host: DeskHost = { read, act: options.act ?? act, sleep: options.sleep };
  // Over each head, a line of Chinese about what the worker is on: named by `options.namer` (cli.ts gives it a model), or the pane's own title if it's Chinese.
  const naming = options.namer ?? null;
  const namer = new Namer({ file: path.join(root, 'names.json'), name: naming ?? (async () => null) });
  const headLabels = new HeadLabels(path.join(root, 'head-labels.json'));
  const issueTitles = new IssueTitles({ file: path.join(root, 'issue-titles.json'), stateDir: process.env.AGENT_OFFICE_PIPELINE_STATE_DIR || undefined, read: options.readIssue });
  const entries = new Map<string, Entry>();
  const projects = new ProjectFloors(options.projectsFile, options.grill?.lobby);
  const live = new LiveTerminals(ctx, {
    pane: id => entries.get(id)?.paneId,
    allowed: (c, id) => {
      const e = entries.get(id), floor = ctx.floorOf(c);
      // The roof has no Floor object; the discovered main conversation belongs there too.
      if (e?.owl) return !!floor || c.peer.floor === ROOF;
      return !!e && !!floor && (floor.id === ALL_FLOOR || floorsOf(e).includes(floor.id));
    },
    act: host.act, read, observe: options.observe, size: options.size, control: options.control,
  });
  let labels = new Map<string, string>();
  let floorList = new Map<string, ProjectFloor>();
  let stopped = false;
  let unavailable = false;
  const failed = () => {
    if (!unavailable) {
      console.warn('agent-office: herdr unavailable; keeping the last snapshot');
      ctx.toastAll('herdr 暂时不可用，保留最后一次画面。', 'warn');
    }
    unavailable = true;
  };
  // Nobody's picked a holiday theme yet: none, so each agent shows its own color (a Halloween zombie
  // is green whichever agent it is). ⚙️ Settings can still turn one on.
  if (!existsSync(path.join(ctx.cfg.dataDir, 'theme.json'))) ctx.themes.set('off', 'herdr');

  /** A project floor (or the lobby), with an empty folder to stand in. */
  function ensureFloor(id: string, name: string): Floor | undefined {
    const have = ctx.floors.get(id);
    if (have) { if (have.def.name !== name) { have.def.name = name; have.project.name = name; ctx.floorsChanged(); } return have; }
    const dir = path.join(root, id);
    mkdirSync(dir, { recursive: true });
    const floor = ctx.openFloor({ id, name, dir, palette: ctx.floors.size % 10, addedBy: 'herdr', addedAt: Date.now() });
    if (floor) ctx.floorsChanged();
    return floor;
  }

  const castle = new CastleRoom(ctx, read, { projectsFile: options.projectsFile });
  // The owl is on no floor: every page draws it on its own (server/owl). A manager is at the castle's council too.
  const floorsOf = (e: Entry) => (e.owl ? [] : castle.floorsOf(e));
  const infoOn = (e: Entry, fid: string) => castle.dress(fid, { ...e.info, deskId: e.desks.get(fid) ?? e.info.deskId }, e.project);

  function send(e: Entry) {
    ctx.floorsChanged();
    for (const fid of floorsOf(e)) {
      const floor = ctx.floors.get(fid);
      if (floor) ctx.toFloor(floor, { t: 'worker.update', worker: infoOn(e, fid) });
    }
  }

  function sendScreen(e: Entry) {
    if (!e.frame) return;
    for (const fid of floorsOf(e)) {
      const floor = ctx.floors.get(fid);
      if (floor) ctx.toFloor(floor, { t: 'screen', workerId: e.info.id, ...e.frame, full: true }, true);
    }
  }

  /**
   * Seats every project floor's team at its long table (herdr/seating.ts), as long as the team is.
   * On a building map without that table (the castle's) they keep the first desks the map has.
   */
  function seatProjects(pending: Set<Entry>) {
    const resized: Floor[] = [];
    for (const floor of ctx.floors.values()) {
      if (floor.def.addedBy !== 'herdr' || floor.id === CASTLE_FLOOR) continue;
      const people = [...entries.values()].filter(e => e.project === floor.id && !e.owl && !isGrillName(e.origName));
      const sitters = people.map(e => ({ id: e.info.id, kind: kindOf(e.info.status), manager: e.manager, seat: e.desks.get(floor.id) }));
      const arranged = ctx.maps.plan().style === 'office' ? arrange(sitters) : undefined;
      // The lobby's table has the dice table (shared/dice.ts), the capsule machine (shared/gacha.ts), the photo booth (shared/photo-booth.ts) and the boss's corner (shared/boss-corner.ts) by it: the pets and the page go round them.
      if (floor.plan.fitTable(arranged && bossCornerTable(floor.id, photoTable(floor.id, gachaTable(floor.id, diceTable(floor.id, arranged.layout)))))) resized.push(floor);
      const seats = arranged?.seats ?? mapSeats(ctx.maps.plan().desks.map(d => d.id), sitters);
      for (const e of people) {
        const desk = seats.get(e.info.id) ?? '';
        if (e.desks.get(floor.id) === desk) continue;
        e.desks.set(floor.id, desk);
        e.info.deskId = desk;
        pending.add(e);
      }
    }
    grills.seat(entries.values(), pending);
    castle.seat(entries.values(), pending);
    // Their new seats go out first, so someone leaving the end of a shrinking table has set off before it is gone.
    for (const e of pending) send(e);
    for (const floor of resized) ctx.toFloor(floor, { t: 'plan', plan: floor.plan.state() });
  }

  async function readScreen(e: Entry) {
    e.reading = true;
    e.readAt = Date.now();
    const out = await read(['pane', 'read', e.paneId, '--source', 'recent', '--lines', String(SCREEN_ROWS - 2), '--format', 'ansi']);
    e.reading = false;
    if (stopped || !out || !entries.has(e.info.id) || live.has(e.info.id)) return;
    ceremony.screen(e.info.id, out);
    // From the top of a cleared screen, so each read stands on its own.
    const text = out.replace(/\r?\n/g, '\r\n');
    e.text = '\x1b[0m\x1b[H\x1b[2J\x1b[3J' + text;
    for (const c of ctx.clients.values()) if (c.attached.has(e.info.id)) ctx.sendTo(c, { t: 'term.snapshot', workerId: e.info.id, data: e.text, cols: SCREEN_COLS, rows: SCREEN_ROWS });
    e.term.write('\x1b[0m\x1b[H\x1b[2J\x1b[3J' + text, () => {
      if (stopped || entries.get(e.info.id) !== e) return;
      e.frame = snapshotScreen(e.term, []);
      sendScreen(e);
    });
  }

  /** Reads the end of a waiting employee's pane for what he is asking, and puts it on him (see herdr/asking.ts). */
  async function readAsking(e: Entry, seq: number | undefined) {
    const fresh = e.askSeq !== seq;
    e.askReading = true;
    e.askAt = Date.now();
    e.askSeq = seq;
    const out = await read(tailCommand(e.paneId, ASK_LINES));
    e.askReading = false;
    if (stopped || entries.get(e.info.id) !== e || e.info.status !== 'needs_input') return;
    const got = out ? askingOf(out) : undefined;
    // The same wait with nothing readable now (the screen has moved on): what was found stays.
    if ((!got && !fresh) || (got?.text === e.info.activity && got?.kind === e.info.asking)) return;
    Object.assign(e.info, { activity: got?.text, asking: got?.kind });
    send(e);
  }

  // Each employee's model and where his task stands, for the staff card (herdr/deliverables.ts).
  const details = new StaffDetailsSource({ events: options.eventsFile ?? DISPATCH_EVENTS, ...options.details });
  // The dispatcher machine: what each new task, hand-back and merge makes it do (herdr/dispatcher.ts).
  const dispatcher = new Dispatcher(options.eventsFile ?? DISPATCH_EVENTS, details.book, details);
  // The main conversation as the owl in the loft, flying the errands it runs (server/owl).
  const owl = startOwl(ctx, read, options.owl);
  const sendToMainPane = mainPaneSender(host, mainPanePicker(read, options.owl?.book), () => !stopped);
  const post = letterPoster(host, owl, sendToMainPane);
  const celebrations = startCelebrations(ctx,
    { workerFloor: (id) => { const e = entries.get(id); return e && !e.owl ? e.project : undefined; }, projects: () => floorList.values() },
    (id) => entries.get(id)?.info, owl);
  const { ceremony, honor } = celebrations;
  // Each employee's pull request: the one on the branch his pane is on (herdr/pr-desk.ts).
  const prs = new DeskPrs({ pulls: options.pulls ?? robotPulls(ctx), merged: (repo) => ceremony.merged(repo), branchOf: options.branchOf ?? cachedBranchOf() });
  // The reviews under way, for the meeting room (herdr/meeting-room.ts).
  const room = new MeetingRoom({ ...roomOptionsFromEnv(), ...options.room }).open(ctx);
  // The grilling panes, each at its floor's meeting table (herdr/grill-room.ts).
  const grills = new GrillRoom(options.grill).open(ctx);

  async function poll() {
    const [agentsOut, spacesOut, tabsOut] = await Promise.all([read(['agent', 'list']), read(['workspace', 'list']), read(['tab', 'list'])]);
    if (stopped) return;
    if (!agentsOut || !spacesOut) { failed(); return; }
    let agents: HerdrAgent[] = [];
    try {
      const parsed = parseLists(agentsOut, spacesOut);
      agents = parsed.agents;
      labels = new Map(parsed.workspaces.map((w) => [w.workspace_id, w.label]));
    } catch {
      failed(); return;
    }
    const labelsOfTabs = tabLabels(tabsOut);
    if (unavailable) ctx.toastAll('herdr 已恢复连接。');
    unavailable = false;
    // The main conversation, while the owl stands for it, sits on no floor (server/owl).
    const mainPane = await owl.mainPane(agents);
    const grouped = await projects.group(agents, mainPane);
    if (stopped) return;
    const staffOf = await details.read(agents);
    const assignedLabels = details.labels(agents);
    const namedMain = mainPane ?? mainPaneForNaming(agents, labelsOfTabs, options.owl?.book ?? details.book, labels);
    if (stopped) return;
    const projectName = (pane: string) => {
      const floor = grouped.byPane.get(pane);
      return floor && floor.id !== LOBBY.id && floor.id !== OTHER.id ? floor.name : undefined;
    };
    for (const msg of await dispatcher.poll({ agents, staff: staffOf, project: projectName })) ctx.broadcast(msg, undefined, msg.t === 'dispatcher.state');
    if (stopped) return;
    for (const f of grouped.floors) ensureFloor(f.id, f.name);
    floorList = new Map(grouped.floors.map(f => [f.id, f]));
    const seen = new Set<string>();
    const pending = new Set<Entry>();
    const desks: Desk[] = [];
    const arrived: string[] = []; // panes new this poll (or since the office started): let out of any dungeon below
    for (const a of agents) {
      const known = [...entries.values()].find(e => e.paneId === a.pane_id);
      const base = idOf(a);
      const id = known?.info.id ?? (entries.has(base) && entries.get(base)!.paneId !== a.pane_id ? collisionId(a) : base);
      if (seen.has(id)) continue;
      seen.add(id);
      ceremony.track(id, { name: a.name ?? '', cwd: a.cwd });
      const workspace = a.workspace_id ?? '';
      const project = grouped.byPane.get(a.pane_id)!.id;
      let e = entries.get(id);
      // Just answered: herdr takes a moment to notice, so he's not still asking in the meantime.
      const status = statusOf(a.agent_status) === 'needs_input' && (e?.handDownUntil ?? 0) > Date.now() ? 'working' : statusOf(a.agent_status);
      const provider = providerOf(a);
      const title = (a.terminal_title_stripped ?? '').trim();
      const issue = issueSight(issueTitles, a.name, grouped.byPane.get(a.pane_id));
      const assigned = chineseLabel(assignedLabels.get(a.pane_id)) ?? issue.label ?? chineseLabel(a.display_agent) ?? chineseLabel(labelsOfTabs.get(a.tab_id ?? ''));
      const sight = { key: issue.key ?? (a.agent_session?.value || a.name || a.pane_id), displayAgent: assigned };
      const { name, nameSource } = paneName(a, namedMain, labelsOfTabs, labels);
      const main = a.pane_id === namedMain;
      if (naming && !main && !issue.pending) namer.consider({ ...sight, name: a.name ?? '', title: issue.label ?? title, workspace: labels.get(a.workspace_id) ?? a.workspace_id, cwd: a.cwd ?? '', tail: () => read(tailCommand(a.pane_id, 40)) });
      // The name over his head and on his task card, from the best source there is: the dispatcher's label, the made-up name, his pane title (Chinese, then any), and for a temporary pane its workspace.
      const topic = a.name ? namer.topic(sight) ?? titleTopic(title) ?? titleStandIn(title) ?? (temporaryName(a.name) ? labels.get(workspace)?.trim() || '临时窗格' : undefined) : undefined;
      const headLabel = headLabels.for(sight.key + ':' + a.pane_id, namer.topic(sight), assigned ?? title, { labels: [a.display_agent, ...(isGrillName(a.name) ? grillHeadLabels(a.display_agent) : [labelsOfTabs.get(a.tab_id ?? '')])], roles: [issue.duty, a.name, assignedLabels.get(a.pane_id)] });
      const was = e?.info.status;
      if (!e) {
        e = {
          info: {
            id,
            kind: 'agent',
            provider,
            deskId: '',
            name, nameSource, mainPane: main,
            color: COLORS[a.agent ?? ''] ?? '#adb5bd',
            status,
            acked: true,
            createdBy: 'herdr',
            createdAt: Date.now(),
            cols: SCREEN_COLS,
            rows: SCREEN_ROWS,
            viewers: [],
            viewerIds: [],
          },
          paneId: a.pane_id ?? '',
          workspace,
          project,
          term: new headless.Terminal({ cols: SCREEN_COLS, rows: SCREEN_ROWS, scrollback: 0, allowProposedApi: true }),
          frame: null,
          readAt: 0,
          reading: false,
          desks: new Map(),
          origName: a.name ?? '',
          manager: false,
        };
        entries.set(id, e);
        arrived.push(id);
      }
      e.paneId = a.pane_id ?? e.paneId;
      const moved = e.project !== project;
      if (moved) {
        const old = ctx.floors.get(e.project);
        if (old) ctx.toFloor(old, { t: 'worker.remove', workerId: id });
        e.desks.delete(e.project);
      }
      // Becoming the owl, it gets up from its desk; no longer the owl, it's seated again below.
      if ((a.pane_id === mainPane) !== !!e.owl) {
        if (!e.owl) { const old = ctx.floors.get(e.project); if (old) ctx.toFloor(old, { t: 'worker.remove', workerId: id }); }
        e.desks.delete(e.project);
        e.owl = a.pane_id === mainPane;
        pending.add(e);
      }
      e.workspace = workspace;
      e.project = project;
      e.tabId = a.tab_id;
      const info = e.info;
      const busy = status === 'working' || status === 'needs_input';
      // Finished just now: it jumps for joy (a spin and confetti, see views.ts) and settles after a bit.
      const justDone = was === 'working' && status === 'done';
      const acked = status === 'needs_input' ? false : justDone ? false : status === e.info.status ? info.acked : true;
      const task = busy && (topic || title) ? { name: topic ?? (a.name || title), summary: headLabel.task } : undefined;
      const staff = staffOf.get(a.pane_id);
      desks.push({ id, floor: project, cwd: a.foreground_cwd || a.cwd });
      const pr = prs.of(id);
      // Since when he has been waiting on you: from the poll that first saw him stop.
      const waiting = status === 'needs_input' || status === 'done';
      const waitingSince = waiting ? (was === status ? (info.waitingSince ?? Date.now()) : Date.now()) : undefined;
      const changed = moved || JSON.stringify(info.headLabel) !== JSON.stringify(headLabel) || info.duty !== issue.duty || info.waitingSince !== waitingSince || JSON.stringify(info.staff) !== JSON.stringify(staff) || JSON.stringify(info.pr) !== JSON.stringify(pr) || info.name !== name || info.nameSource !== nameSource || info.mainPane !== main || info.topic !== topic || info.provider !== provider || was !== status || info.acked !== acked || info.title !== title || JSON.stringify(info.task) !== JSON.stringify(task) || info.deskId !== e.desks.get(project);
      e.origName = a.name ?? '';
      // A failed tab read keeps the head seat of whoever was found by their tab label before.
      e.manager = isManager(a, labelsOfTabs.get(a.tab_id ?? '')) || (!tabsOut && e.manager);
      Object.assign(info, { headLabel, duty: issue.duty, staff, pr, name, nameSource, mainPane: main, topic, color: COLORS[a.agent ?? ''] ?? '#adb5bd', status, acked, title, task, provider, waitingSince, deskId: e.desks.get(project) ?? info.deskId, workingSince: status === 'working' ? (info.workingSince ?? Date.now()) : undefined });
      if (justDone) {
        clearTimeout(e.cheerTimer);
        const entry = e;
        e.cheerTimer = setTimeout(() => {
          if (entry.info.status !== 'done') return;
          entry.info.acked = true;
          send(entry);
        }, CHEER_MS);
      }
      if (status === 'needs_input') {
        if (e.paneId && !e.askReading && (e.askSeq !== a.state_change_seq || (!info.activity && Date.now() - (e.askAt ?? 0) >= ASK_RETRY_MS))) void readAsking(e, a.state_change_seq);
      } else {
        e.askSeq = undefined;
        if (info.activity !== undefined || info.asking) { info.activity = undefined; info.asking = undefined; pending.add(e); }
      }
      if (changed) pending.add(e);
      const every = busy ? BUSY_SCREEN_MS : QUIET_SCREEN_MS;
      if (!live.has(id) && !e.reading && e.paneId && (was !== status || Date.now() - e.readAt >= every)) void readScreen(e);
    }
    prs.track(desks);
    // A pane that's gone: its worker packs up and walks out.
    for (const [id, e] of entries) {
      if (seen.has(id)) continue;
      entries.delete(id);
      ceremony.forget(id);
      ctx.floorsChanged();
      clearTimeout(e.cheerTimer);
      e.term.dispose();
      for (const fid of floorsOf(e)) {
        const floor = fid === CASTLE_FLOOR ? undefined : ctx.floors.get(fid);
        if (floor) ctx.toFloor(floor, { t: 'worker.remove', workerId: id, ...keptOnClose(ctx, floor, e.info) });
      }
      castle.closed(e.info);
    }
    for (const id of arrived) releaseOnReturn(ctx, id);
    seatProjects(pending);
    const owlEntry = [...entries.values()].find(e => e.owl);
    owl.poll([...entries.values()].filter(e => !e.owl).map(e => ({ id: e.info.id, paneId: e.paneId, floor: e.project, deskId: e.desks.get(e.project), staff: e.info.staff })), owlEntry && { ...owlEntry.info, deskId: '' });
    updateBossStaff(ctx, agents, entries.values(), owl.view());
    // Reuse the existing floor lifecycle so visitors leave a removed project safely.
    const wanted = new Set(grouped.floors.map(f => f.id));
    for (const floor of [...ctx.floors.values()]) if (floor.def.addedBy === 'herdr' && !wanted.has(floor.id) && floor.id !== CASTLE_FLOOR) ctx.closeFloor(floor, 'herdr');
    // Map order is the building's bottom-to-top order, shared by the tower and elevator.
    for (const f of grouped.floors) {
      const floor = ctx.floors.get(f.id);
      if (floor) { ctx.floors.delete(f.id); ctx.floors.set(f.id, floor); }
    }
    ctx.floorsChanged();
    await room.update(agents, entries.values(), ctx.floors.values());
    await grills.update(agents, entries.values());
  }

  let busy = false;
  const tick = () => {
    if (busy) return;
    busy = true;
    poll()
      .catch(() => { if (!stopped) failed(); })
      .finally(() => (busy = false));
  };
  let timer: NodeJS.Timeout;
  console.log('  🐑 herdr: showing the agents in herdr panes (AGENT_OFFICE_HERDR=1)');

  const paneSearch = new PaneSearch(read);
  const onFloor = (floor: Floor | undefined) => [...entries.values()].filter((e) => floor && floorsOf(e).includes(floor.id));
  const source: HerdrSource = {
    refresh: poll,
    sendToMainPane,
    stop() {
      stopped = true;
      celebrations.stop();
      owl.stop();
      castle.stop();
      room.close(ctx);
      grills.close(ctx);
      live.stop();
      active.delete(ctx);
      clearInterval(timer);
      for (const e of entries.values()) {
        clearTimeout(e.cheerTimer);
        e.term.dispose();
      }
    },
    counts: (floor) => { const list = onFloor(floor); return { workers: list.length, busy: list.filter(e => e.info.status === 'working').length, waiting: list.filter(e => !e.info.acked).length }; },
    snapshot: (id) => { const e = entries.get(id); return e ? { data: e.text ?? '', cols: SCREEN_COLS, rows: SCREEN_ROWS } : undefined; },
    workers: (floor) => [...onFloor(floor).map((e) => infoOn(e, floor!.id)), ...(floor?.id === CASTLE_FLOOR ? castle.workers() : [])],
    screens: (floor) => onFloor(floor).flatMap((e) => (e.frame ? [{ workerId: e.info.id, frame: e.frame }] : [])),
    search: (floor, needle) => paneSearch.search(onFloor(floor).filter(e => e.paneId).map(e => ({ workerId: e.info.id, paneId: e.paneId })), needle),
    project: (floorId) => floorList.get(floorId),
    tasks: (floorId) => ({
      configured: details.configured(),
      tasks: [...entries.values()].flatMap((e) => {
        const { task, stage } = e.info.staff ?? {};
        return e.project === floorId && task ? [{ workerId: e.info.id, worker: e.info.name, name: task.name, stage: stage ?? 'working', startedAt: task.startedAt ?? 0 }] : [];
      }),
    }),
    card: async (workerId) => {
      const e = entries.get(workerId);
      if (!e) return;
      const card = await readCard(host, { workerId, paneId: e.paneId, origName: e.origName, workspace: labels.get(e.workspace) ?? e.workspace });
      if (e.tabId) {
        try {
          const out = JSON.parse(await read(['tab', 'list', '--workspace', e.workspace]));
          const tab = out?.result?.tabs?.find((t: { tab_id?: string }) => t.tab_id === e.tabId);
          card.tab = typeof tab?.label === 'string' ? tab.label : e.tabId;
        } catch { card.tab = e.tabId; }
      }
      return card;
    },
    document: async (workerId, token, which) => {
      const e = entries.get(workerId);
      return e ? details.document(e.paneId, token, which) : { error: 'stale' };
    },
    owl: () => owl.view(),
    owlId: () => owl.workerId(),
    castle: () => castle,
    jump: async (workerId) => {
      const e = entries.get(workerId);
      return e ? deskJump(host, e.paneId) : { ok: false, error: '这个员工已经不在了。' };
    },
    reply: async (workerId, text) => {
      const e = entries.get(workerId);
      if (!e) return { ok: false, error: '这个员工已经不在了。' };
      if (e.info.status !== 'needs_input') return { ok: false, error: '他现在没有在等你回复。' };
      const said = cleanReply(text);
      const r = await deskReply(host, e.paneId, said);
      if (!r.ok) return r;
      ctx.broadcast({ t: 'desk.said', workerId, text: said });
      if (r.confirmed) {
        // His hand goes down now; herdr's own word on it comes with the next polls.
        e.handDownUntil = Date.now() + HAND_DOWN_MS;
        Object.assign(e.info, { status: 'working', acked: true, workingSince: Date.now(), waitingSince: undefined, activity: undefined, asking: undefined });
        send(e);
        return { ok: true };
      }
      return { ok: true, error: '话已发出，但他还没有反应。' };
    },
    post: async (text, floor) => {
      const r = await post(text);
      if (r.ok) {
        ctx.broadcast({ t: 'mailbox.posted', floor, at: Date.now() });
        owl.collect(floor);
      }
      return r;
    },
  };
  active.set(ctx, source);
  ensureFloor(ALL_FLOOR, LOBBY.name);
  castle.start(ensureFloor);
  await poll().catch(failed);
  void honor.read().catch(() => {});
  timer = setInterval(tick, options.pollMs ?? POLL_MS);
  return source;
}
