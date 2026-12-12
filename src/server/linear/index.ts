// The whiteboards' Linear data. Every minute and a half it reads, from Linear, the issues with the
// 今天 label (floor one's board) and those of each project in config/linear-boards.json, and keeps
// them; a floor's board is picked from what it has kept, so a page asking costs nothing. With no key on
// this machine it keeps sample cards instead, so the board can still be seen working.
import { execFile } from 'node:child_process';
import { emptyColumns, shapeColumns, startOfDay, type LinearBoard, type LinearNode } from '../../shared/linear.js';
import type { Ctx } from '../office/context.js';
import { floorIdOf } from '../herdr/mapping.js';
import { herdrBin } from '../herdr/bin.js';
import { loadConfig, projectFor, type LinearBoardsConfig, type WorkspaceInfo } from './config.js';
import { fetchProject, fetchToday, linearPost, type Fetched, type Post } from './client.js';
import { findKey, tail4 } from './key.js';
import { sampleNodes } from './sample.js';

export const READ_EVERY_MS = 90_000;
const ALL_FLOOR = 'herdr-all';
const DAY = 86_400_000;
const NO_KEY = '示例数据：这台电脑上没有找到 Linear 密钥';

interface Kept {
  fetched: Fetched;
  readAt: number;
  /** Set when the last read failed: this is older data. */
  failed?: string;
}

export interface Deps {
  dataDir: string;
  /** A way to ask Linear, or null when there is no key. */
  post: Post | null;
  /** The herdr workspaces by floor id; empty when herdr isn't there. */
  workspaces: () => Promise<Map<string, WorkspaceInfo>>;
  config?: LinearBoardsConfig;
  now?: () => number;
}

export class LinearBoards {
  private config: LinearBoardsConfig;
  private kept = new Map<string, Kept>();
  private spaces = new Map<string, WorkspaceInfo>();
  private timer?: NodeJS.Timeout;
  private reading?: Promise<void>;

  constructor(private deps: Deps) {
    this.config = deps.config ?? loadConfig(deps.dataDir);
  }

  private now() {
    return (this.deps.now ?? Date.now)();
  }

  start() {
    void this.refresh();
    this.timer = setInterval(() => void this.refresh(), READ_EVERY_MS);
    this.timer.unref();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Reads everything again. One read at a time. */
  refresh(): Promise<void> {
    this.reading ??= this.read().finally(() => (this.reading = undefined));
    return this.reading;
  }

  private async read() {
    this.spaces = await this.deps.workspaces().catch(() => this.spaces);
    const now = this.now();
    const { post } = this.deps;
    const jobs: [string, () => Promise<Fetched>][] = [];
    const todaySince = startOfDay(now) - this.config.today.doneWithinDays * DAY;
    const projectSince = now - this.config.projectDoneWithinDays * DAY;
    if (post) {
      jobs.push(['today', () => fetchToday(post, this.config.today.label, this.config.today.view, todaySince)]);
      for (const p of new Set(this.config.floors.map((f) => f.project))) jobs.push([`project:${p}`, () => fetchProject(post, p, projectSince)]);
    } else {
      const sample = (seed: number): Fetched => ({ nodes: sampleNodes(now, seed), home: 'https://linear.app', page: 'https://linear.app' });
      jobs.push(['today', async () => ({ ...sample(0), nodes: sampleNodes(now, 0).filter((_, i) => [0, 2, 3, 7].includes(i)) })]);
      [...new Set(this.config.floors.map((f) => f.project))].forEach((p, i) => jobs.push([`project:${p}`, async () => sample((i + 1) * 100)]));
    }
    await Promise.all(
      jobs.map(async ([key, run]) => {
        try {
          this.kept.set(key, { fetched: await run(), readAt: now });
        } catch (err) {
          const old = this.kept.get(key);
          const why = (err as Error).message.replace(/lin_api_\w+/g, '…');
          console.warn(`agent-office: Linear read failed for ${key}: ${why}`);
          if (old) this.kept.set(key, { ...old, failed: why });
          else this.kept.set(key, { fetched: { nodes: [], home: '' }, readAt: 0, failed: why });
        }
      }),
    );
  }

  /** The board for a floor, from what has been read. With no Linear key it says so (`sample`), whichever floor it is for. */
  board(floorId: string, floorName: string): LinearBoard {
    const board = this.boardFor(floorId, floorName);
    return this.deps.post ? board : { ...board, sample: true };
  }

  private boardFor(floorId: string, floorName: string): LinearBoard {
    if (floorId === ALL_FLOOR) return this.make('today', '今天三件事', this.config.today.doneWithinDays);
    const project = projectFor(this.config, this.spaces.get(floorId) ?? { label: floorName });
    if (!project) return { kind: 'none', title: floorName, url: this.kept.get('today')?.fetched.home ?? '', columns: emptyColumns(), note: '这一层还没有对应的 Linear 项目', readAt: 0 };
    return this.make(`project:${project}`, project, this.config.projectDoneWithinDays);
  }

  private make(key: string, title: string, doneDays: number): LinearBoard {
    const kind = key === 'today' ? 'today' : 'project';
    const k = this.kept.get(key);
    if (!k) return { kind, title, url: '', columns: emptyColumns(), note: '正在读取 Linear…', readAt: 0 };
    const now = this.now();
    const doneSince = kind === 'today' ? startOfDay(now) - doneDays * DAY : now - doneDays * DAY;
    let note: string | undefined;
    if (!this.deps.post) note = NO_KEY;
    else if (k.failed) note = k.readAt ? `Linear 读取失败，显示 ${Math.max(1, Math.round((now - k.readAt) / 60_000))} 分钟前的内容` : 'Linear 读取失败';
    else if (kind === 'today' && !k.fetched.nodes.length) note = 'Linear 里还没有带「今天」标签的条目';
    return { kind, title, url: k.fetched.page ?? k.fetched.home, columns: shapeColumns(k.fetched.nodes as LinearNode[], { doneSince }), note, readAt: k.readAt };
  }
}

function herdrWorkspaces(): Promise<Map<string, WorkspaceInfo>> {
  return new Promise((resolve, reject) => {
    execFile(herdrBin(), ['workspace', 'list'], { timeout: 5000, maxBuffer: 8 << 20 }, (err, out) => {
      if (err) return reject(err);
      try {
        const list = JSON.parse(out)?.result?.workspaces;
        if (!Array.isArray(list)) throw new Error('bad list');
        resolve(new Map(list.filter((w: any) => typeof w?.workspace_id === 'string').map((w: any) => [floorIdOf(w.workspace_id), { label: String(w.label ?? ''), repo: w.worktree?.repo_name }])));
      } catch (e) {
        reject(e);
      }
    });
  });
}

const running = new WeakMap<Ctx, Promise<LinearBoards>>();

/** The office's Linear boards, started the first time a page asks. */
export function linearOf(ctx: Ctx): Promise<LinearBoards> {
  let p = running.get(ctx);
  if (!p) {
    p = (async () => {
      const found = await findKey();
      console.log(found ? `agent-office: Linear boards read with the key from ${found.from} (${tail4(found.key)})` : 'agent-office: no Linear key found; the whiteboards show sample cards');
      const boards = new LinearBoards({ dataDir: ctx.cfg.dataDir, post: found ? linearPost(found.key) : null, workspaces: herdrWorkspaces });
      boards.start();
      return boards;
    })();
    running.set(ctx, p);
  }
  return p;
}
