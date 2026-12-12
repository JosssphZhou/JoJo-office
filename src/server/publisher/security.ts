import { isAgentProvider } from '../../shared/providers.js';
import { createHash } from 'node:crypto';
import { closeSync, constants, fstatSync, openSync, readFileSync } from 'node:fs';
import type { WorkerInfo, WorkerStatus } from '../../shared/protocol/workers.js';

const LOOPBACK = new Set(['127.0.0.1', '[::1]']);
export function validateEndpoints(source: string, destination: string): { source: URL; destination: URL } {
  const local = new URL(source), remote = new URL(destination);
  if (local.protocol !== 'ws:' || !LOOPBACK.has(local.hostname) || local.pathname !== '/ws' || local.username || local.password || local.search || local.hash) throw new Error('Source must be a loopback ws://127.0.0.1:PORT/ws URL');
  if ((remote.protocol !== 'wss:' && !(remote.protocol === 'ws:' && LOOPBACK.has(remote.hostname))) || remote.pathname !== '/room/publisher' || remote.username || remote.password || remote.search || remote.hash) throw new Error('Destination must be a secure /room/publisher WebSocket URL');
  return { source: local, destination: remote };
}

/** Read by descriptor, so permissions and contents belong to the same regular file. */
export function readPublisherToken(file: string): string {
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const st = fstatSync(fd);
    if (!st.isFile() || (st.mode & 0o777) !== 0o600 || st.size > 512 || (process.getuid && st.uid !== process.getuid())) throw new Error('Publisher token must be an owned regular file with mode 0600');
    const token = readFileSync(fd, 'utf8').trim();
    if (!/^[A-Za-z0-9_-]{32,256}$/.test(token)) throw new Error('Invalid publisher token file');
    return token;
  } finally { closeSync(fd); }
}

export const publicId = (id: string): string => createHash('sha256').update(id).digest('hex').slice(0, 24);
const text = (v: unknown, limit: number): string => typeof v === 'string' ? v.slice(0, limit) : '';
const size = (v: unknown, fallback: number, max: number): number => typeof v === 'number' && Number.isFinite(v) ? Math.max(1, Math.min(max, Math.floor(v))) : fallback;
export const dimensions = (value: Record<string, unknown>) => ({ cols: size(value.cols, 120, 320), rows: size(value.rows, 40, 120) });
const statuses = new Set<WorkerStatus>(['starting', 'idle', 'working', 'needs_input', 'done', 'exited', 'offline']);

/** Explicit allowlist. Never spread a source worker: it contains local paths and session identifiers. */
export function publicWorker(value: unknown): WorkerInfo | undefined {
  if (!value || typeof value !== 'object') return;
  const w = value as Record<string, unknown>;
  if (typeof w.id !== 'string' || !w.id || w.id.length > 256) return;
  const result: WorkerInfo = {
    id: publicId(w.id), kind: w.kind === 'shell' ? 'shell' : 'agent',
    deskId: text(w.deskId, 80), name: text(w.name, 80),
    color: typeof w.color === 'string' && /^#[0-9a-f]{6}$/i.test(w.color) ? w.color : '#4f86f7',
    status: statuses.has(w.status as WorkerStatus) ? w.status as WorkerStatus : 'idle',
    acked: w.acked === true, createdBy: 'publisher', createdAt: typeof w.createdAt === 'number' && Number.isFinite(w.createdAt) ? w.createdAt : 0,
    ...dimensions(w), viewers: [], viewerIds: [],
  };
  if (isAgentProvider(w.provider)) result.provider = w.provider;
  if (['pane', 'tab', 'workspace', 'main', 'fallback'].includes(String(w.nameSource))) result.nameSource = w.nameSource as WorkerInfo['nameSource'];
  if (w.activity) result.activity = text(w.activity, 1000);
  if (w.topic) result.topic = text(w.topic, 200);
  if (w.task && typeof w.task === 'object') {
    const task = w.task as Record<string, unknown>;
    result.task = { name: text(task.name, 200), summary: text(task.summary, 1000) };
  }
  return result;
}
