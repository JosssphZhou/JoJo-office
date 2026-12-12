// The office that scripts/verify-office.mjs starts and drives: a herdr observer office on 127.0.0.1 whose
// herdr is simulated (as tests/browser/fake-herdr-office.ts), or a visitor office with its demo data.
// Nothing here reads a real herdr pane, task folder or the boss's state: every AGENT_OFFICE_* variable is
// taken out of the environment by the parent, the parts that are on come from --features, and the home is
// a fresh folder the parent removes afterwards. The projector's folder and pin are the two set back here,
// from --briefings and --pin, and the office only reads that folder.
// Usage: node --import tsx scripts/verify-office/instance.ts <options as JSON>
// Prints one line `VERIFY-OFFICE-READY {"port":…,"pid":…}` once it answers on its port.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { NO_FEATURES, type OfficeFeatures } from '../../src/shared/features.js';
import { CLOSED_PANES, MAIN_STATUS, MERGED_PRS } from './main-pane.mjs';
import { GRILL_FOCUS, GRILL_ROOT, grillFolder, grillPanes } from './grill-pane.mjs';
import { castleFixture, castleSession } from './castle-fixture.js';
import { workBoardsFixture } from './workboards-fixture.js';
import { verificationTerminals } from './terminal.js';
import { claudeScreen } from './demo-screen.js';

interface Options {
  mode: 'herdr' | 'visitor';
  port: number;
  home: string;
  publicDir: string;
  workers: number;
  projects: number;
  /** Every simulated pane's columns and rows. */
  screen?: [number, number];
  /** What the panes show: the coloured test lines (left out), or a made-up Claude Code waiting for input (demo-screen.ts), for recordings. */
  look?: 'claude';
  features: Partial<OfficeFeatures>;
  /** The projector's films (--briefings), and the one pinned among them (--pin). */
  briefings?: string;
  pin?: string;
  /** A caller-supplied copy of dispatch records, for this instance only. */
  dispatchEvents?: string;
  /** Original log targets mapped to a01, a02, ... without altering its rows. */
  dispatchTargets?: string[];
  /** A robot state for the simulated gateway (scripts/verify-office/robot.ts); left out, the robot is unconfigured. */
  robot?: string;
  /** The staff's pane titles in order (--titles), each the task an agent shows; left out, `任务 a01` and so on. */
  titles?: string[];
  /** Who to answer first (--waiting-first): the real model with the key `keyCommand` prints, or an answer in its place. */
  waitingFirst?: { real: true; keyCommand: string } | { real?: false; pick: string; confidence: number };
  /** Isolated questions and a temporary signed owner session for the decision verifier. */
  castle?: boolean;
  /** Native local project for expansion, with a temporary owner session and no real agents. */
  expansion?: boolean;
  /** A made-up list of merged pull requests (--merged) the simulated gh answers from the start, for the honor wall. */
  merged?: string;
}

const opts = JSON.parse(process.argv[2] ?? '{}') as Options;
if (!opts.port || !opts.home || !opts.publicDir) throw new Error('usage: instance.ts <{"mode","port","home","publicDir",…}>');

if (opts.briefings) process.env.AGENT_OFFICE_BRIEFING_DIR = opts.briefings;
if (opts.pin) process.env.AGENT_OFFICE_BRIEFING_PIN = opts.pin;

const ready = () => console.log(`VERIFY-OFFICE-READY ${JSON.stringify({ port: opts.port, pid: process.pid })}`);

if (opts.mode === 'visitor') {
  const { startVisitorServer, VISITOR_DEFAULTS } = await import('../../src/server/visitor/server.js');
  const office = await startVisitorServer({ ...VISITOR_DEFAULTS, host: '127.0.0.1', port: opts.port, publicDir: opts.publicDir, stateDir: path.join(opts.home, 'visitor') });
  const stop = () => void Promise.resolve(office.shutdown()).finally(() => process.exit(0));
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
  ready();
} else {
  const castle = opts.castle ? castleFixture(opts.home) : undefined;
  const { startServer } = await import('../../src/server/server.js');
  const { sourceConfig } = await import('../../src/server/herdr/mode.js');
  const STATUSES = ['working', 'working', 'blocked', 'idle', 'done'];
  // Merges: the first floor's repository is watched, through a gh that only says what `npm run verify -- merge` wrote.
  process.env.AGENT_OFFICE_MERGE_REPOS = 'verify/demo-project';
  process.env.AGENT_OFFICE_MERGE_POLL_MS = '2000';
  process.env.AGENT_OFFICE_GH = path.join(import.meta.dirname, 'fake-gh.sh');
  process.env.VERIFY_MERGED = path.join(opts.home, MERGED_PRS);
  // A made-up history to start from (--merged): the first answer, which the merge ceremony takes as history and the honor wall counts.
  if (opts.merged) copyFileSync(opts.merged, process.env.VERIFY_MERGED);
  // One git repository per project floor; herdr puts a pane on the floor of the repository its cwd is in.
  const repos = Array.from({ length: Math.max(1, opts.projects) }, (_, i) => {
    const repo = path.join(opts.home, 'repos', i === 0 ? 'demo-project' : `demo-project-${i + 1}`);
    mkdirSync(repo, { recursive: true });
    execFileSync('git', ['init', '-q'], { cwd: repo });
    return repo;
  });
  // The work boards (--features workBoards): made-up task folders per floor and a deploy record in the first floor's repository.
  if (opts.features.workBoards && !castle) workBoardsFixture(opts.home, repos[0]);
  // The repository of questions not yet on a project: a grilling pane there meets in the lobby (see grill-pane.mjs).
  const mainAgent = path.join(opts.home, 'repos', 'main-agent');
  mkdirSync(mainAgent, { recursive: true });
  execFileSync('git', ['init', '-q'], { cwd: mainAgent });
  type Pane = { name: string; status: string; tab: string; cwd: string; title: string; label?: string };
  const panes: Pane[] = [];
  // A manager per floor at the head of its table, then the staff dealt out over the floors.
  repos.forEach((cwd, i) => panes.push({ name: `mgr-${i + 1}`, status: 'working', tab: `${path.basename(cwd)} 工程经理`, cwd, title: '排期和派活' }));
  for (let i = 0; i < opts.workers; i++) {
    const name = `a${String(i + 1).padStart(2, '0')}`;
    panes.push({ name, status: STATUSES[i % STATUSES.length], tab: name, cwd: repos[i % repos.length], title: opts.titles?.[i] ?? `任务 ${name}` });
  }
  // The main conversation: no agent name, in the tab called 主对话. With the owl on, it is the owl. Its
  // status is what `npm run verify -- main-pane <status>` last wrote to MAIN_STATUS (see instances.mjs).
  const main: Pane = { name: '', status: 'idle', tab: '主对话', cwd: repos[0], title: '主对话' };
  panes.push(main);
  const mainStatus = () => {
    try {
      main.status = readFileSync(path.join(opts.home, MAIN_STATUS), 'utf8').trim() || main.status;
    } catch {
      // never set: as it started
    }
  };

  /** The grilling panes `npm run verify -- grill open` opened, each a pane from then on; its pane id goes in its folder's 窗格ID unless it was opened with `nofile`. */
  const syncGrills = () => {
    for (const g of grillPanes(opts.home)) {
      if (panes.some((p) => p.name === g.name)) continue;
      const i = panes.length;
      panes.push({ name: g.name, status: 'idle', tab: '主对话', cwd: g.where === 'main' ? mainAgent : (repos[Number(g.where) - 1] ?? repos[0]), title: g.label, label: g.label });
      if (g.file) writeFileSync(path.join(grillFolder(opts.home, g.label), '窗格ID'), `w1:p${i}\n`);
    }
  };
  /** The pane the boss's keyboard is in (`npm run verify -- grill focus <name>`). */
  const focused = () => {
    try {
      return readFileSync(path.join(opts.home, GRILL_FOCUS), 'utf8').trim();
    } catch {
      return '';
    }
  };

  /** The panes `npm run verify -- close-pane <name>` closed: herdr no longer lists them. */
  const open = () => {
    let closed: string[] = [];
    try {
      closed = readFileSync(path.join(opts.home, CLOSED_PANES), 'utf8').split('\n').filter(Boolean);
    } catch {
      // none closed
    }
    return panes.map((p, i) => ({ p, i })).filter(({ p }) => !closed.includes(p.name || '主对话'));
  };

  const SCREEN = { cols: opts.screen?.[0] ?? 100, rows: opts.screen?.[1] ?? 30 };
  const screen = (typed?: string) => {
    if (opts.look === 'claude') return claudeScreen(SCREEN, typed);
    // Chinese and Latin mixed as an agent writes them, and a run of each, to check that a Chinese character takes two cells.
    const lines = ['\x1b[1;36m验证用的模拟窗格\x1b[0m', '主控已经恢复，回到了关掉之前的同一段对话，之前的上下文都在。', '- 工作区：新建了一个叫「主控」的工作区，工作目录是 ~/projects/main-agent', '- 会话：续上了原来的 Claude 会话（编号开头 df433f2b），模型是 Opus 5.5', 'WWWWWWWWWWWWWWWWWWWW|', '中中中中中中中中中中|', 'abc中文def混排ghi，标点。123 [Opus 5.5] 33% | example-app'];
    for (let i = 1; lines.length < SCREEN.rows - 1; i++) lines.push(`\x1b[3${(i % 7) + 1}mLINE ${String(i).padStart(3, '0')} 模拟输出\x1b[0m`);
    lines.push('\x1b[1;32m❯\x1b[0m');
    return `\x1b[H\x1b[2J${lines.join('\r\n')}${typed === undefined ? '' : `\r\n输入已收到：${typed}`}`;
  };
  const dispatch = opts.dispatchEvents ? (await import('./dispatch.js')).verificationDispatches(opts.home, opts.dispatchEvents, panes.map(p => p.name), opts.dispatchTargets) : undefined;
  const cfg = sourceConfig(opts.expansion
    ? [repos[0], '--source', 'native', '--host', '127.0.0.1', '--no-open', '--weather', 'clear', '--projects', path.join(opts.home, 'projects'), '--port', String(opts.port), '--home', path.join(opts.home, 'state')]
    : ['--source', 'herdr', '--port', String(opts.port), '--home', path.join(opts.home, 'state')]);
  const terminals = verificationTerminals(opts.home, screen, SCREEN, pane => open().some(({ i }) => pane === `w1:p${i}`), castle?.replied);
  const features: OfficeFeatures = { ...NO_FEATURES, ...opts.features };
  const counselor = features.counselor ? (await import('./counselor.js')).verificationCounselor(opts.home) : undefined;
  const robot = features.robot && opts.robot ? await (await import('./robot.js')).verificationRobot(opts.robot) : undefined;
  const wf = opts.waitingFirst;
  const waitingFirst = !wf
    ? undefined
    : wf.real
      ? { env: { AGENT_OFFICE_WAITING_FIRST: '1', AGENT_OFFICE_PET_JEV_KEY_COMMAND: wf.keyCommand } }
      : {
          env: { AGENT_OFFICE_WAITING_FIRST: '1' },
          // In the model's place: the raised hand whose name or task has the word in it, as sure as --waiting-first says.
          ask: async (waiters: { key: string; name: string; task?: string }[]) => {
            console.log(`verify waiting-first asked (simulated answer): ${JSON.stringify(waiters)}`);
            const w = waiters.find((x) => `${x.name} ${x.task ?? ''}`.includes(wf.pick)) ?? waiters[0];
            return { choice: w.key, confidence: wf.confidence };
          },
        };
  const office = await startServer(cfg, {
    publicDir: opts.publicDir,
    features,
    waitingFirst,
    counselor: counselor?.options,
    herdr: opts.expansion ? undefined : {
      pollMs: 500,
      size: async () => SCREEN,
      observe: terminals.observe,
      act: terminals.act,
      control: terminals.control,
      projectsFile: path.join(opts.home, 'none.toml'),
      eventsFile: opts.dispatchEvents ?? path.join(opts.home, 'none'),
      ...(dispatch ? { details: dispatch.details } : {}),
      // The server's owl reads AGENT_OFFICE_OWL unless told: it follows --features here, with no dispatch book.
      owl: { enabled: features.owl, book: path.join(opts.home, 'none.json') },
      // Grilling panes (grill-pane.mjs): their task folders in the instance's own home, and its own main-agent repository.
      grill: { roots: [path.join(opts.home, GRILL_ROOT)], lobby: mainAgent },
      run: async (args) => {
        const terminal = terminals.read(args);
        if (terminal !== undefined) return terminal;
        if (args[0] === 'agent') { mainStatus(); syncGrills(); dispatch?.sync(); }
        if (args[0] === 'agent') return JSON.stringify({ result: { agents: open().map(({ p, i }) => ({ pane_id: `w1:p${i}`, workspace_id: 'w1', tab_id: `w1:t${i}`, name: p.name, agent: 'claude', agent_status: castle?.status(p.name, p.status) ?? p.status, cwd: p.cwd, ...(p.label ? { display_agent: p.label } : {}), focused: !!p.name && p.name === focused(), ...(dispatch ? { agent_session: { value: `verify-session-${i}` } } : {}), terminal_title_stripped: p.title })) } });
        if (args[0] === 'workspace') return JSON.stringify({ result: { workspaces: [{ workspace_id: 'w1', label: '验证' }] } });
        if (args[0] === 'tab') return JSON.stringify({ result: { tabs: open().map(({ p, i }) => ({ tab_id: `w1:t${i}`, workspace_id: 'w1', label: p.tab })) } });
        return 'simulated pane output';
      },
    },
  });
  if (castle || opts.expansion) await castleSession(opts.home, `http://127.0.0.1:${opts.port}`, office);
  const stop = () => {
    counselor?.stop();
    robot?.stop();
    office.shutdown();
    process.exit(0);
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
  ready();
}
