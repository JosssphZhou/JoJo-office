/** Isolated real office + fake robot gateway/gbot. Never connects to the robot's real services or herdr panes. */
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { WebSocketServer } from 'ws';
import { loadConfig } from '../../src/server/config.js';
import { startServer } from '../../src/server/server.js';
import { NO_FEATURES } from '../../src/shared/features.js';

export const freeRobotPort = () => new Promise<number>(resolve => {
  const server = net.createServer();
  server.listen(0, '127.0.0.1', () => { const port = (server.address() as net.AddressInfo).port; server.close(() => resolve(port)); });
});

export async function robotFixture(options: { publicDir?: string; native?: boolean; off?: boolean } = {}) {
  const home = mkdtempSync(path.join(os.tmpdir(), 'office-robot-'));
  const calls: { path: string; body: unknown }[] = [];
  let connected = true;
  let failBot = false;
  let failSay = false;
  const text = '已经收到你的消息。\n\n' + '这是测试专用回复，用来检查气泡预览和全文窗口。'.repeat(12) + '\n<script>window.robotInjected=true</script>';
  const upstream = http.createServer(async (req, res) => {
    if (req.url === '/debug/status') {
      res.setHeader('content-type','application/json');
      res.end(JSON.stringify({ device: { connected, battery_pct: 73, device_id: 'PRIVATE_DEVICE', transcript: 'PRIVATE_TRANSCRIPT' }, gemini: { connected: true, token_usage: 'PRIVATE_USAGE' }, wake_gate: { state: 'LISTENING', transcript: 'PRIVATE_TRANSCRIPT' }, audio: { tts_active: false, text: 'PRIVATE_TRANSCRIPT' }, recent: { transcripts: ['PRIVATE_TRANSCRIPT'], tool_calls: ['PRIVATE_TOOL'] }, debug: 'PRIVATE_TOP' }));
      return;
    }
    if (req.url !== '/send' || req.method !== 'POST') { res.writeHead(404).end(); return; }
    let body = '';
    for await (const chunk of req) body += chunk;
    calls.push({ path: req.url ?? '', body: JSON.parse(body) });
    if (failBot) { res.writeHead(502, { 'content-type': 'application/json' }).end(JSON.stringify({ ok: false, error: 'PRIVATE_BACKEND_PATH' })); return; }
    res.writeHead(200, { 'content-type':'application/x-ndjson' });
    res.end([ { ok: true, event:'first', reply:'已经收到你的消息。' }, { ok:true, event:'more', reply:text.split('\n\n')[1] }, { ok:true, event:'done', reply:text.split('\n\n')[1] } ].map(x => JSON.stringify(x)+'\n').join(''));
  });
  await new Promise<void>(resolve => upstream.listen(0,'127.0.0.1',resolve));
  const upPort = (upstream.address() as net.AddressInfo).port;
  const ws = new WebSocketServer({ server: upstream });
  ws.on('connection', socket => socket.on('message', data => {
    const msg = JSON.parse(data.toString());
    calls.push({ path:'say', body:msg });
    socket.send(JSON.stringify({ payload: { jsonrpc:'2.0', id:msg.payload.id, result: failSay ? { error: 'PRIVATE_SPEECH_ERROR' } : { content:[{ type:'text', text:'ok' }] } } }));
  }));
  const env = { AGENT_OFFICE_ROBOT_STATUS_URL: `http://127.0.0.1:${upPort}/debug/status`, AGENT_OFFICE_ROBOT_SEND_URL: `http://127.0.0.1:${upPort}/send`, AGENT_OFFICE_ROBOT_SAY_URL: `ws://127.0.0.1:${upPort}`, AGENT_OFFICE_ROBOT_BOT:'office-test' };
  const original = Object.fromEntries(Object.keys(env).map(k => [k, process.env[k]]));
  Object.assign(process.env, env);
  const port = await freeRobotPort();
  const cfg = loadConfig(['--home',home,'--port',String(port),'--password','robot-fixture','--no-open']);
  cfg.source = options.native ? 'native' : 'herdr';
  const publicDir = options.publicDir ?? path.join(home,'public');
  if (!options.publicDir) { mkdirSync(publicDir); writeFileSync(path.join(publicDir,'index.html'),'<html><head></head><body>office</body></html>'); }
  const office = await startServer(cfg, { publicDir, features:{ ...NO_FEATURES, robot:!options.off }, herdr:{
    pollMs:100_000, projectsFile:path.join(home,'none.toml'), eventsFile:path.join(home,'none.jsonl'),
    details:{ book:path.join(home,'none.json'), roots:[], session:async () => undefined },
    run: async args => {
      if (args[0] === 'agent' && args[1] === 'list') return JSON.stringify({ result:{ agents:[{ pane_id:'test:pG', workspace_id:'test', name:'robot-test-grok', display_agent:'机器人测试员', agent:'grok', agent_status:'idle' }] } });
      if (args[0] === 'workspace') return JSON.stringify({ result:{ workspaces:[{ workspace_id:'test',label:'机器人测试' }] } });
      return '';
    },
  } });
  const base = `http://127.0.0.1:${port}`;
  // Materialize its context-scoped service while these test-only environment values are installed.
  let cookie = '';
  if (options.native) {
    const login = await fetch(base+'/api/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({password:'robot-fixture'})});
    cookie = (login.headers.get('set-cookie') ?? '').split(';')[0];
  }
  if (!options.off) await fetch(base+'/robot/status',{headers:cookie ? {cookie} : {}});
  for (const [k,v] of Object.entries(original)) if (v === undefined) delete process.env[k]; else process.env[k]=v;
  return {
    office, base, home, text, calls, cookie,
    connected(value: boolean) { connected=value; }, failBot(value: boolean) { failBot=value; }, failSay(value: boolean) { failSay=value; },
    async close() { office.shutdown(); for (const c of ws.clients) c.terminate(); ws.close(); await new Promise<void>(resolve => upstream.close(() => resolve())); rmSync(home,{recursive:true,force:true}); },
  };
}
