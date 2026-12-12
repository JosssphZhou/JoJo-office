import WebSocket from 'ws';
import type { WorkerInfo } from '../../shared/protocol/workers.js';
import { Screen, type PublishedScreen } from './frames.js';
import { publicWorker, publicId, dimensions } from './security.js';

interface Entry { worker: WorkerInfo; screen?: Screen }
interface Feed { socket: WebSocket; entries: Map<string, Entry>; seen: number; ready: boolean; floor?: string }
export interface SourceSnapshot { workers: WorkerInfo[]; screens: Record<string, PublishedScreen> }
const MAX_WORKERS = 32;
const MAX_FLOORS = 8;
const EXPIRES = 15000;

/** Every outgoing local message is constructed here, never forwarded from the cloud. */
export class LocalSource {
  private feeds = new Map<string, Feed>();
  private stopped = false;
  private wanted = new Set<string>();
  private timer: ReturnType<typeof setInterval>;
  private retry?: ReturnType<typeof setTimeout>;
  constructor(private url: URL, private changed: () => void) {
    this.connect('');
    this.timer = setInterval(() => {
      const now = Date.now();
      if (this.feeds.get('')?.ready) for (const floor of this.wanted) this.connect(floor);
      for (const feed of this.feeds.values()) {
        if (now - feed.seen > EXPIRES) feed.socket.terminate();
        else if (feed.socket.readyState === WebSocket.OPEN) feed.socket.ping();
      }
    }, 5000);
    this.timer.unref();
  }
  private clear(feed: Feed): void {
    for (const entry of feed.entries.values()) entry.screen?.dispose();
    feed.entries.clear(); feed.ready = false;
  }
  private connect(floor: string): void {
    if (this.stopped || this.feeds.has(floor)) return;
    const url = new URL(this.url);
    url.searchParams.set('name', '工作分享'); url.searchParams.set('lite', '1');
    if (floor) url.searchParams.set('floor', floor);
    const socket = new WebSocket(url, { origin: `http://${url.host}`, maxPayload: 2 * 1024 * 1024, handshakeTimeout: 10000, followRedirects: false });
    const feed: Feed = { socket, entries: new Map(), seen: Date.now(), ready: false, floor: floor || undefined };
    this.feeds.set(floor, feed);
    socket.on('error', () => {});
    socket.on('pong', () => { feed.seen = Date.now(); });
    socket.on('message', (raw) => {
      feed.seen = Date.now();
      try { this.receive(floor, feed, JSON.parse(raw.toString()) as Record<string, unknown>); } catch { /* Invalid local frames never leave this process. */ }
    });
    socket.on('close', () => {
      if (this.feeds.get(floor) !== feed) return;
      this.feeds.delete(floor); this.clear(feed); this.changed();
      if (!floor && !this.stopped) {
        // A lost directory means its floor list is no longer authoritative.
        for (const f of this.feeds.values()) { this.clear(f); f.socket.terminate(); }
        this.feeds.clear();
        this.retry = setTimeout(() => this.connect(''), 2000); this.retry.unref();
      }
    });
  }
  private floors(value: unknown, home?: string): void {
    if (!Array.isArray(value)) return;
    const wanted = new Set<string>(value.flatMap(f => f && typeof f.id === 'string' && f.id !== home && !f.cloning ? [f.id as string] : []).slice(0, MAX_FLOORS - 1));
    this.wanted = wanted;
    for (const [key, feed] of this.feeds) if (key && !wanted.has(key)) { this.feeds.delete(key); this.clear(feed); feed.socket.terminate(); }
    for (const key of wanted) this.connect(key);
  }
  private receive(key: string, feed: Feed, msg: Record<string, unknown>): void {
    if (msg.t === 'welcome' || msg.t === 'floor.enter') {
      this.clear(feed); feed.ready = true;
      feed.floor = typeof msg.floor === 'string' ? msg.floor : undefined;
      if (Array.isArray(msg.workers)) for (const worker of msg.workers) this.worker(feed, worker);
      if (!key) this.floors(msg.floors, feed.floor);
      this.watch(feed); this.changed();
    } else if (msg.t === 'floors' && !key) this.floors(msg.floors, feed.floor);
    else if (msg.t === 'worker.update') { this.worker(feed, msg.worker); this.watch(feed); }
    else if (msg.t === 'worker.remove' && typeof msg.workerId === 'string') {
      feed.entries.get(msg.workerId)?.screen?.dispose(); feed.entries.delete(msg.workerId); this.watch(feed);
    } else if (['term.snapshot', 'term.data', 'live.frame'].includes(String(msg.t)) && typeof msg.workerId === 'string') {
      const entry = feed.entries.get(msg.workerId);
      if (!entry) return;
      const dims = dimensions(msg);
      entry.screen ??= new Screen(dims.cols, dims.rows);
      entry.screen.write(msg, msg.t === 'term.snapshot' || msg.full === true);
    } else if (msg.t === 'live.closed' && typeof msg.workerId === 'string') {
      const entry = feed.entries.get(msg.workerId);
      if (entry) { entry.screen?.dispose(); entry.screen = undefined; }
    }
  }
  private worker(feed: Feed, raw: unknown): void {
    const worker = publicWorker(raw);
    if (!worker) return;
    const id = (raw as { id: string }).id;
    const existing = feed.entries.get(id);
    if (existing) { existing.worker = worker; return; }
    if ([...this.feeds.values()].reduce((n, f) => n + f.entries.size, 0) >= MAX_WORKERS) return;
    feed.entries.set(id, { worker });
    feed.socket.send(JSON.stringify({ t: 'worker.attach', workerId: id }));
  }
  private watch(feed: Feed): void {
    if (feed.socket.readyState === WebSocket.OPEN) feed.socket.send(JSON.stringify({ t: 'live.watch', workerIds: [...feed.entries.keys()].slice(0, 8) }));
  }
  snapshot(): SourceSnapshot | undefined {
    if (!this.feeds.get('')?.ready) return;
    const workers = new Map<string, WorkerInfo>(), screens: Record<string, PublishedScreen> = {};
    for (const feed of this.feeds.values()) for (const [id, entry] of feed.entries) {
      workers.set(entry.worker.id, entry.worker);
      const screen = entry.screen?.snapshot();
      if (screen) screens[publicId(id)] = screen;
    }
    return { workers: [...workers.values()], screens };
  }
  stop(): void {
    this.stopped = true; clearInterval(this.timer); clearTimeout(this.retry);
    for (const feed of this.feeds.values()) { this.clear(feed); feed.socket.terminate(); }
    this.feeds.clear();
  }
}
