// What model and reasoning effort an agent's own session says it runs on. herdr doesn't report either
// (`herdr agent list` has the session's id or path and nothing else), so they come from the session log
// each agent CLI writes: Claude Code's project log, Codex's rollout file, pi's session file. Only the end
// of a log is read, and a session is looked at again at most every REREAD_MS, so a 15 MB log costs
// one small read now and then, not one every poll.

import { readdirSync, statSync } from 'node:fs';
import { open } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { HerdrAgent } from './mapping.js';

export interface SessionMeta {
  model?: string;
  effort?: string;
}

/** How a session's meta is looked up: the default reads the logs below, a test passes its own. */
export type SessionReader = (agent: HerdrAgent) => Promise<SessionMeta | undefined>;

/** How much of the end of a log is read, and of the start of one that records its model once, up front (pi). */
const TAIL_BYTES = 768 * 1024;
const HEAD_BYTES = 64 * 1024;
/** How long a session's answer stands before its log is looked at again, and how long before a log that wasn't found is looked for again. */
const REREAD_MS = 10_000;
const RESCAN_MS = 30_000;

const str = (v: unknown): string | undefined => (typeof v === 'string' && v && !v.startsWith('<') ? v : undefined);

/** Each line of `text` that is a JSON object, newest first, parsed only when `wanted` says its raw text is worth it. A line cut off by where the read started is skipped. */
function* newestFirst(text: string, wanted: (line: string) => boolean): Generator<Record<string, any>> {
  const lines = text.split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i].startsWith('{') || !wanted(lines[i])) continue;
    try {
      yield JSON.parse(lines[i]);
    } catch {
      // cut off
    }
  }
}

/** Claude Code: the last assistant line's model, with the effort it carries. `<synthetic>` lines are the CLI's own notices, not the model. */
export function claudeMeta(text: string): SessionMeta | undefined {
  for (const l of newestFirst(text, (raw) => raw.includes('"assistant"'))) {
    const model = l.type === 'assistant' ? str(l.message?.model) : undefined;
    if (model) return { model, effort: str(l.effort) };
  }
  return undefined;
}

/** Codex: the last `turn_context`, which is written at each turn with the model and effort it ran on. */
export function codexMeta(text: string): SessionMeta | undefined {
  for (const l of newestFirst(text, (raw) => raw.includes('"turn_context"'))) {
    const p = l.type === 'turn_context' ? l.payload : undefined;
    const model = str(p?.model) ?? str(p?.collaboration_mode?.settings?.model);
    if (model) return { model, effort: str(p?.effort) ?? str(p?.collaboration_mode?.settings?.reasoning_effort) };
  }
  return undefined;
}

/** pi: the last `model_change` and `thinking_level_change`, which may sit far back, at the start. */
export function piMeta(text: string): SessionMeta | undefined {
  let model: string | undefined;
  let effort: string | undefined;
  const wanted = (raw: string) => raw.includes('"model_change"') || raw.includes('"thinking_level_change"');
  // Newest first: the first of each kind is the one in force.
  for (const l of newestFirst(text, wanted)) {
    if (!model && l.type === 'model_change') model = str(l.modelId);
    else if (!effort && l.type === 'thinking_level_change') effort = str(l.thinkingLevel);
    if (model && effort) break;
  }
  return model ? { model, effort } : undefined;
}

/** Calls `onFile` with each file at `depth` levels under `dir` (0: in `dir` itself). A folder that can't be read is skipped. */
function walk(dir: string, depth: number, onFile: (file: string, name: string) => void) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    if (depth > 0 && e.isDirectory()) walk(path.join(dir, e.name), depth - 1, onFile);
    else if (depth === 0 && e.isFile()) onFile(path.join(dir, e.name), e.name);
  }
}

/** Session ids to log files, found by name and rescanned when an id isn't there (a new session) no more than every RESCAN_MS. */
class LogIndex {
  private files = new Map<string, string>();
  private scannedAt = 0;
  constructor(
    private readonly dir: () => string,
    private readonly depth: number,
    private readonly idOf: (name: string) => string | undefined,
  ) {}

  find(id: string): string | undefined {
    const known = this.files.get(id);
    if (known || Date.now() - this.scannedAt < RESCAN_MS) return known;
    this.scannedAt = Date.now();
    this.files.clear();
    walk(this.dir(), this.depth, (file, name) => {
      const found = this.idOf(name);
      if (found) this.files.set(found, file);
    });
    return this.files.get(id);
  }
}

async function readEnds(file: string, head: boolean): Promise<string> {
  const fd = await open(file, 'r');
  try {
    const { size } = await fd.stat();
    const len = Math.min(size, TAIL_BYTES);
    const buf = Buffer.alloc(len);
    await fd.read(buf, 0, len, size - len);
    let text = buf.toString('utf8');
    if (head && size > len) {
      const start = Buffer.alloc(Math.min(size, HEAD_BYTES));
      await fd.read(start, 0, start.length, 0);
      text = start.toString('utf8') + '\n' + text;
    }
    return text;
  } finally {
    await fd.close();
  }
}

const UUID = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/;

/** The reader that looks at the session logs under `home` (the user's home folder). */
export function logReader(home = os.homedir()): SessionReader {
  const claude = new LogIndex(() => path.join(home, '.claude/projects'), 1, (name) => name.match(UUID)?.[1]);
  const codex = new LogIndex(() => path.join(home, '.codex/sessions'), 3, (name) => (name.startsWith('rollout-') ? name.match(UUID)?.[1] : undefined));
  const cache = new Map<string, { at: number; stamp: string; meta?: SessionMeta }>();

  return async (agent) => {
    const id = agent.agent_session?.value;
    if (!id) return undefined;
    const kind = agent.agent;
    if (kind !== 'claude' && kind !== 'codex' && kind !== 'pi') return undefined;
    const key = `${kind}:${id}`;
    const had = cache.get(key);
    if (had && Date.now() - had.at < REREAD_MS) return had.meta;
    const file = kind === 'pi' ? (path.isAbsolute(id) ? id : undefined) : (kind === 'claude' ? claude : codex).find(id);
    let stamp = '';
    try {
      if (file) {
        const st = statSync(file);
        stamp = `${st.size}:${st.mtimeMs}`;
      }
    } catch {
      // gone since it was found
    }
    if (had && stamp === had.stamp) {
      had.at = Date.now();
      return had.meta;
    }
    let meta: SessionMeta | undefined;
    if (file && stamp) {
      try {
        const text = await readEnds(file, kind === 'pi');
        meta = (kind === 'claude' ? claudeMeta : kind === 'codex' ? codexMeta : piMeta)(text);
      } catch {
        // unreadable now: not reported, and looked at again next time
      }
    }
    // A session with no log yet (just opened) or no turn yet is asked again in REREAD_MS.
    cache.set(key, { at: Date.now(), stamp, meta });
    return meta;
  };
}
