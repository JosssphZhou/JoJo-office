// Own named Herdr session, synthetic pane lifecycle, real observer/socket/browser path.
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync, openSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { createServer } from 'node:net';
const out = process.argv[2];
if (!out) throw new Error('Pass an evidence directory');
mkdirSync(out, { recursive: true });
// Fail before making any panes when the task's temporary port belongs to somebody else.
const probe = createServer();
await new Promise((resolve, reject) => { probe.once('error', reject); probe.listen(4897, '127.0.0.1', resolve); });
await new Promise(resolve => probe.close(resolve));
const session = `label-study-${Date.now()}`;
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('HERDR_') && !k.startsWith('AGENT_OFFICE_')));
const sock = path.join(homedir(), '.config/herdr/sessions', session, 'herdr.sock');
const log = openSync(path.join(out, 'session.log'), 'a');
const host = spawn('herdr', ['--session', session, 'server'], { env, stdio: ['ignore', log, log] });
const call = (...args) => JSON.parse(execFileSync('herdr', ['--session', session, ...args], { env, encoding: 'utf8' }) || '{}');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let office;
let stopping = false;
async function stop(code = 0) {
  if (stopping) return; stopping = true;
  office?.kill('SIGTERM');
  try { call('server', 'stop'); } catch {}
  host.kill('SIGTERM');
  writeFileSync(path.join(out, 'stopped.json'), JSON.stringify({ session, stopped: new Date().toISOString() }));
  process.exit(typeof code === 'number' ? code : 0);
}
process.on('SIGTERM', stop); process.on('SIGINT', stop);
try {
  for (let i = 0; i < 100 && !existsSync(sock); i++) await sleep(100);
  const space = call('workspace', 'create', '--label', 'agent-office-老板herdr接口', '--cwd', process.cwd(), '--no-focus').result;
  const wid = space.workspace.workspace_id;
  const topics = ['3D 办公室本地化八个功能的规格', '员工卡片只保留当前任务和必要操作', '流水线员工中文标签跟随', '三只狗不叠在同一个位置', '访客规则API', '访客规矩前端', '外出动画', '审阅界面', '老板herdr接口', '会议室空间与工位布局', '双向接口联动', '录音漏字排查', '需要特别长但无法可靠概括的新任务名称以及其他补充要求', ''];
  const panes = [];
  for (const [i, topic] of topics.entries()) {
    const tab = call('tab', 'create', '--workspace', wid, '--label', topic || '测试员工', '--cwd', process.cwd(), '--no-focus').result;
    const pane = tab.root_pane.pane_id;
    if (topic) call('pane', 'rename', pane, topic);
    call('pane', 'run', pane, `printf '\\033]0;${topic || 'Codex'}\\007'; for label_line in {1..64}; do printf '标签研究测试员工 ${i + 1} 行 %s\\n' "$label_line"; done; cat`);
    call('pane', 'report-agent', '--source', session, '--agent', 'codex', '--state', i === 4 || i === 9 ? 'blocked' : i === 11 ? 'idle' : 'working', pane);
    panes.push({ pane, topic, status: i === 4 || i === 9 ? 'blocked' : i === 11 ? 'idle' : 'working' });
  }
  // Avoid external namer and live project/event sources in this isolated fixture.
  Object.assign(env, { HERDR_SOCKET_PATH: sock, AGENT_OFFICE_CLAUDE_BIN: '/usr/bin/false', AGENT_OFFICE_OWL: '0', AGENT_OFFICE_NAMER: 'off', AGENT_OFFICE_KING: '标签研究' });
  const home = path.join(out, 'office-home');
  // Explicit synthetic naming results travel through the production cache/observer path.
  // No model output is fabricated as a live naming call; the test manifest names this fixture.
  const shortNames = ['办公室', '员工卡片', '流水线', '宠物布局', '访客接口', '访客界面', '外出动画', '界面审查', '老板接口', '会议空间', '双向联动', '录音排查'];
  mkdirSync(path.join(home, '.agent-office/herdr'), { recursive: true });
  writeFileSync(path.join(home, '.agent-office/herdr/names.json'), JSON.stringify(Object.fromEntries(panes.slice(0,12).map((p,i)=>[p.pane,{name:shortNames[i],label:p.topic,title:p.topic,at:Date.now()}]))));
  office = spawn('node', ['--import', 'tsx', 'src/server/cli.ts', '--source', 'herdr', '--port', '4897', '--home', home, '--no-open'], { env, stdio: ['ignore', log, log] });
  writeFileSync(path.join(out, 'fixture.json'), JSON.stringify({ session, sock, port: 4897, panes, parentPid: process.pid }, null, 2));
  console.log(JSON.stringify({ session, port: 4897, workers: panes.length, syntheticNames: true }));
  const code = await new Promise(r => office.on('exit', r));
  await stop(code ?? 1);
} catch (e) { console.error(e); await stop(1); }
