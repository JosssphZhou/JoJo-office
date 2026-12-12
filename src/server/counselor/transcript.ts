// What the counselor said last, read from her Claude session's transcript (a `.jsonl` of one JSON object
// a line) rather than from what her terminal shows. Only the end of the file is read.
import { open, readdir, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { cleanCounselorText } from '../../shared/counselor.js';

/** Her last turn as the page is told it (see CounselorSaid). `id` is the last row it came from. */
export interface LastTurn {
  id: string;
  text: string;
  asked: string;
  thinking: boolean;
}

/** How much of the end of a transcript is read. */
const TAIL_BYTES = 1 << 20;

type Row = { type?: unknown; uuid?: unknown; isSidechain?: unknown; isMeta?: unknown; message?: { content?: unknown } };
type Block = { type?: unknown; text?: unknown };

const blocks = (row: Row): Block[] => (Array.isArray(row.message?.content) ? (row.message!.content as Block[]) : []);

/** What the boss typed, when `row` is a prompt of his: not a tool's result, a slash command's echo or something Claude Code put in itself. */
function promptOf(row: Row): string | null {
  if (row.type !== 'user' || row.isSidechain === true || row.isMeta === true) return null;
  const content = row.message?.content;
  const text = typeof content === 'string' ? content : blocks(row).some((b) => b?.type === 'tool_result') ? null : blocks(row).filter((b) => b?.type === 'text' && typeof b.text === 'string').map((b) => b.text as string).join(' ');
  if (text === null || /^\s*<(command-|local-command-)/.test(text)) return null;
  return text;
}

/** Her words in `row`, when it's one of her replies with any: text blocks only, no thinking or tool calls. */
function wordsOf(row: Row): string | null {
  if (row.type !== 'assistant' || row.isSidechain === true) return null;
  const text = blocks(row).filter((b) => b?.type === 'text' && typeof b.text === 'string').map((b) => (b.text as string).trim()).filter(Boolean).join('\n\n');
  return text || null;
}

/** Her last turn in these transcript lines: everything she wrote after the last prompt, or the turn before while she hasn't written yet. */
export function lastTurn(lines: readonly string[]): LastTurn | null {
  let asked = '';
  let turn: string[] = [];
  let said: { id: string; text: string } | null = null;
  let thinking = false;
  for (const line of lines) {
    if (!line.trim()) continue;
    let row: Row;
    try {
      row = JSON.parse(line);
    } catch {
      continue;
    }
    if (!row || typeof row !== 'object') continue;
    const prompt = promptOf(row);
    if (prompt !== null) {
      asked = cleanCounselorText(prompt);
      turn = [];
      thinking = true;
      continue;
    }
    const words = wordsOf(row);
    if (words === null) continue;
    turn.push(words);
    said = { id: typeof row.uuid === 'string' ? row.uuid : '', text: turn.join('\n\n') };
    thinking = false;
  }
  if (!said && !asked) return null;
  return { id: said?.id ?? '', text: said?.text ?? '', asked, thinking };
}

/** The last TAIL_BYTES of a file as whole lines (a line cut at the front is dropped). */
export async function tailLines(file: string, bytes = TAIL_BYTES): Promise<string[]> {
  const fh = await open(file, 'r');
  try {
    const { size } = await fh.stat();
    const start = Math.max(0, size - bytes);
    const buf = Buffer.alloc(size - start);
    await fh.read(buf, 0, buf.length, start);
    const lines = buf.toString('utf8').split('\n');
    if (start > 0) lines.shift();
    return lines;
  } finally {
    await fh.close();
  }
}

/** `~` at the front of a folder named in the environment is the home folder. */
export const expandHome = (dir: string) => (dir === '~' || dir.startsWith('~/') ? path.join(os.homedir(), dir.slice(1)) : dir);

const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Which transcript in `dir` is hers: the one named after the session herdr says her pane runs, when
 * it's there, else the one written last. Undefined when there's none.
 */
export async function transcriptFile(dir: string, session?: string): Promise<string | undefined> {
  if (session && SESSION_ID.test(session)) {
    const named = path.join(dir, `${session}.jsonl`);
    try {
      if ((await stat(named)).isFile()) return named;
    } catch {
      // not written yet: the newest one stands in
    }
  }
  let names: string[];
  try {
    names = (await readdir(dir)).filter((n) => n.endsWith('.jsonl'));
  } catch {
    return undefined;
  }
  let best: { file: string; at: number } | undefined;
  for (const n of names) {
    const file = path.join(dir, n);
    try {
      const st = await stat(file);
      if (st.isFile() && (!best || st.mtimeMs > best.at)) best = { file, at: st.mtimeMs };
    } catch {
      // gone since the listing
    }
  }
  return best?.file;
}
