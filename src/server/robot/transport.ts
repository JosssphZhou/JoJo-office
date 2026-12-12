import { randomUUID } from 'node:crypto';
import WebSocket from 'ws';
import { MAX_ROBOT_REPLY } from '../../shared/robot.js';

/** Configuration belongs to the server environment only. No credentials or redirects are accepted. */
export function robotUrl(raw: string | undefined, protocols = ['http:', 'https:']): URL {
  if (!raw) throw new Error('unconfigured');
  const url = new URL(raw);
  if (!protocols.includes(url.protocol) || url.username || url.password) throw new Error('invalid configuration');
  return url;
}

export async function fetchRobot(url: string | undefined, init: RequestInit, timeout: number): Promise<Response> {
  const response = await fetch(robotUrl(url), { ...init, redirect: 'error', signal: AbortSignal.timeout(timeout) });
  if (!response.ok) { await response.body?.cancel(); throw new Error('upstream failed'); }
  return response;
}

export async function readBounded(response: Response, limit: number): Promise<string> {
  if (!response.body) throw new Error('empty response');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0, text = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) throw new Error('response too large');
      text += decoder.decode(value, { stream: true });
    }
    return text + decoder.decode();
  } finally { await reader.cancel(); }
}

/** The proxy's done record repeats the last sentence. Only first/more records contribute to the full reply. */
export async function sendToBot(url: string | undefined, bot: string, text: string): Promise<string> {
  const response = await fetchRobot(url, { method: 'POST', headers: { 'content-type': 'application/json', 'X-Stackchan-Stream': '1' }, body: JSON.stringify({ bot, text }) }, 180_000);
  const raw = await readBounded(response, 512 * 1024);
  const stream = response.headers.get('content-type')?.includes('ndjson');
  const records = stream ? raw.trim().split('\n').filter(Boolean).map(line => JSON.parse(line)) : [JSON.parse(raw)];
  const parts: string[] = [];
  for (const r of records) {
    if (r.ok !== true) throw new Error('bot failed');
    if (r.event === 'done') continue;
    if (typeof r.reply === 'string' && r.reply.trim()) parts.push(r.reply.trim());
  }
  const reply = parts.join('\n\n');
  if (!reply || Array.from(reply).length > MAX_ROBOT_REPLY) throw new Error('invalid reply');
  return reply;
}

/** Attach to the existing gateway command socket; never start a second gateway or handshake as a device. */
export function sayToGateway(url: string | undefined, text: string): Promise<void> {
  const target = robotUrl(url, ['ws:', 'wss:']);
  return new Promise((resolve, reject) => {
    const id = randomUUID();
    const ws = new WebSocket(target, { handshakeTimeout: 5000, maxPayload: 64 * 1024 });
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      ws.terminate();
      error ? reject(error) : resolve();
    };
    const timer = setTimeout(() => finish(new Error('speech timeout')), 90_000);
    ws.on('error', () => finish(new Error('speech failed')));
    ws.on('close', () => finish(new Error('speech closed')));
    ws.on('open', () => ws.send(JSON.stringify({ session_id: 'office-robot', type: 'mcp', payload: { jsonrpc: '2.0', id, method: 'tools/call', params: { name: 'say', arguments: { text } } } })));
    ws.on('message', data => {
      try {
        const frame = JSON.parse(data.toString());
        const p = frame.payload ?? frame;
        if (p.id !== id) return;
        if (p.error || !p.result || p.result.error || p.result.isError) return finish(new Error('speech refused'));
        // Some gateway tools wrap their own failure in text content.
        for (const c of p.result.content ?? []) {
          if (c.type !== 'text') continue;
          try { if (JSON.parse(c.text)?.error) return finish(new Error('speech refused')); } catch { /* ordinary text result */ }
        }
        finish();
      } catch { finish(new Error('invalid speech reply')); }
    });
  });
}
