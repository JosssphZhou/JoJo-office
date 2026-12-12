import WebSocket from 'ws';
import { LocalSource } from './source.js';
import { validateEndpoints, readPublisherToken } from './security.js';

export interface PublisherOptions {
  source: string;
  destination: string;
  tokenFile: string;
  /** Logs fixed status words only. Never raw connection errors or local payloads. */
  status?: (status: 'connecting' | 'online' | 'offline' | 'reconnecting' | 'stopped') => void;
}
/** Outbound-only bridge. Cloud messages have no handler and can never become local commands. */
export function startPublisher(options: PublisherOptions): { stop(): void } {
  const urls = validateEndpoints(options.source, options.destination);
  const token = readPublisherToken(options.tokenFile);
  let socket: WebSocket | undefined, source: LocalSource | undefined, retry: ReturnType<typeof setTimeout> | undefined;
  let stopped = false, seq = 0, lastPong = Date.now(), retryMs = 1000, state = '';
  const report = (next: Parameters<NonNullable<PublisherOptions['status']>>[0]) => { if (state !== next) { state = next; options.status?.(next); } };
  function publish(): void {
    if (socket?.readyState !== WebSocket.OPEN) return;
    if (socket.bufferedAmount > 3 * 1024 * 1024) { socket.terminate(); return; }
    const snapshot = source?.snapshot();
    report(snapshot ? 'online' : 'offline');
    const packet = snapshot ? { type: 'publisher.snapshot', seq: ++seq, ...snapshot } : { type: 'publisher.offline', seq: ++seq };
    const body = JSON.stringify(packet);
    // JSON escaping can expand terminal data: the serialized packet is bounded as well.
    if (Buffer.byteLength(body) <= 2200000) socket.send(body);
    else socket.send(JSON.stringify({ type: 'publisher.offline', seq: ++seq }));
  }
  function connect(): void {
    if (stopped) return;
    report('connecting');
    const ws = new WebSocket(urls.destination, { headers: { Authorization: `Bearer ${token}` }, maxPayload: 4096, handshakeTimeout: 10000, followRedirects: false });
    socket = ws;
    ws.on('error', () => {});
    ws.on('open', () => {
      retryMs = 1000; lastPong = Date.now(); seq = 0;
      source = new LocalSource(urls.source, publish); publish();
    });
    ws.on('pong', () => { lastPong = Date.now(); });
    ws.on('close', () => {
      source?.stop(); source = undefined;
      if (stopped) return;
      report('reconnecting');
      retry = setTimeout(connect, retryMs); retry.unref(); retryMs = Math.min(30000, retryMs * 2);
    });
  }
  const timer = setInterval(() => {
    if (socket?.readyState === WebSocket.OPEN) {
      if (Date.now() - lastPong > 15000) socket.terminate();
      else { socket.ping(); publish(); }
    }
  }, 2000);
  // Keep the standalone command alive between retries, when no socket holds the event loop.
  connect();
  return { stop() {
    if (stopped) return;
    stopped = true; clearInterval(timer); clearTimeout(retry);
    if (socket?.readyState === WebSocket.OPEN) { socket.send(JSON.stringify({ type: 'publisher.offline', seq: ++seq })); socket.close(1000); }
    else socket?.terminate();
    const closing = socket;
    const deadline = setTimeout(() => closing?.terminate(), 1000); deadline.unref();
    source?.stop(); source = undefined; report('stopped');
  } };
}
