import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, readdir, realpath } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { BossItem } from '../../shared/boss-queue.js';
import { realish } from '../herdr/deliverables.js';

type Decision = Extract<BossItem, { kind: 'decision' }>;
interface Held { item: Decision; root: string; file: string; stamp: string }
const HEAD_BYTES = 1024;
const DOC_BYTES = 2 * 1024 * 1024;
const pending = (text: string) => /^\uFEFF?状态\s*[：:]\s*待决策\s*$/.test(text.split(/\r?\n/, 1)[0]);
const expand = (root: string) => realish(root.startsWith('~/') ? path.join(os.homedir(), root.slice(2)) : root);

/** Only regular files under an unchanged, canonical root; no linked directory or file. */
async function safeRead(root: string, file: string, limit: number, whole = false) {
  const dir = path.dirname(file);
  if (!dir.startsWith(root + path.sep) || await realpath(dir) !== dir || await realpath(root) !== root) throw Error('outside root');
  const st = await lstat(file);
  if (!st.isFile() || (whole && st.size > limit)) throw Error('unavailable');
  const fd = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const actual = await fd.stat();
    if (!actual.isFile() || actual.dev !== st.dev || actual.ino !== st.ino || (whole && actual.size > limit)) throw Error('changed');
    const buf = Buffer.alloc(Math.min(actual.size, limit));
    let size = 0;
    while (size < buf.length) {
      const { bytesRead } = await fd.read(buf, size, buf.length - size, size);
      if (!bytesRead) break;
      size += bytesRead;
    }
    if (await realpath(dir) !== dir || await realpath(root) !== root) throw Error('changed directory');
    const after = await fd.stat();
    if (after.size !== actual.size || after.mtimeMs !== actual.mtimeMs || after.ctimeMs !== actual.ctimeMs) throw Error('changed file');
    return { text: buf.subarray(0, size).toString('utf8'), at: actual.mtimeMs, stamp: `${actual.size}:${actual.mtimeMs}:${actual.ctimeMs}` };
  } finally { await fd.close(); }
}

async function directories(dir: string): Promise<string[]> {
  try {
    if (!(await lstat(dir)).isDirectory() || await realpath(dir) !== dir) return [];
    return (await readdir(dir, { withFileTypes: true })).filter(e => e.isDirectory() && !e.name.startsWith('.')).map(e => e.name).sort();
  } catch { return []; }
}

/** Reads only <root>/<project>/任务/<task>/交回.md, with no recursive disk walk. */
export class Decisions {
  private roots: string[];
  private held = new Map<string, Held>();
  constructor(roots: string[]) { this.roots = [...new Set(roots.filter(Boolean).map(expand))]; }

  async scan(): Promise<Decision[]> {
    const next = new Map<string, Held>();
    for (const root of this.roots) {
      for (const project of await directories(root)) {
        const tasks = path.join(root, project, '任务');
        for (const task of await directories(tasks)) {
          const file = path.join(tasks, task, '交回.md');
          const id = createHash('sha256').update(file).digest('hex').slice(0, 32);
          try {
            const st = await lstat(file);
            const stamp = `${st.size}:${st.mtimeMs}:${st.ctimeMs}`;
            const old = this.held.get(id);
            // Revalidate the directory even for a cached head: it may have become a link.
            if (old?.stamp === stamp && st.isFile() && await realpath(path.dirname(file)) === path.dirname(file)) {
              next.set(id, old); continue;
            }
            const head = await safeRead(root, file, HEAD_BYTES);
            if (pending(head.text)) next.set(id, { root, file, stamp: head.stamp, item: { kind: 'decision', project: project.normalize('NFC'), task: task.normalize('NFC'), since: head.at, file: id } });
          } catch { /* Missing or linked files are absent from the queue. */ }
        }
      }
    }
    this.held = next;
    return [...next.values()].map(h => h.item).sort((a, b) => a.since - b.since || a.file.localeCompare(b.file));
  }

  source(id: string): string | undefined { return this.held.get(id)?.file; }

  async document(id: unknown): Promise<{ id: string; title: string; body: string } | undefined> {
    if (typeof id !== 'string') return;
    const held = this.held.get(id);
    if (!held) return;
    try {
      const doc = await safeRead(held.root, held.file, DOC_BYTES, true);
      if (!pending(doc.text)) return;
      return { id, title: `${held.item.project} · ${held.item.task}`, body: doc.text };
    } catch { return; }
  }
}
