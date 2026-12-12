// Explicit opt-in: creates only its own named headless Herdr session, never the caller's session.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { awayOffice, until } from './support/away-office.js';

const exec = promisify(execFile);
test('real named Herdr pane receives none of the away journey, while the state file and browsers follow every step', { skip: !process.env.AWAY_HERDR_EVIDENCE, timeout: 120000 }, async t => {
  const evidence = path.resolve(process.env.AWAY_HERDR_EVIDENCE!); mkdirSync(evidence, { recursive: true });
  const name = `away-api-test-${Date.now().toString(36)}`;
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('HERDR_')));
  const transcript: object[] = [];
  const run = async (args: string[]) => {
    const { stdout } = await exec('herdr', ['--session', name, ...args], { env, timeout: 10000, maxBuffer: 4 << 20 });
    return stdout;
  };
  const processLog: string[] = [];
  const child = spawn('herdr', ['--session', name, 'server'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', b => processLog.push(b.toString())); child.stderr.on('data', b => processLog.push(b.toString()));
  t.after(async () => {
    for (const action of ['stop', 'delete']) {
      const result = await exec('herdr', ['session', action, name, '--json'], { env, timeout: 10000 }).then(r => r.stdout, e => String(e));
      transcript.push({ cleanup: action, result });
    }
    if (child.exitCode === null) child.kill('SIGTERM');
    writeFileSync(path.join(evidence, 'terminal-transcript.json'), JSON.stringify(transcript, null, 2));
    writeFileSync(path.join(evidence, 'herdr-server.log'), processLog.join(''));
  });
  let ready = false;
  for (let i = 0; i < 80 && !ready; i++) {
    try { await run(['workspace', 'list']); ready = true; } catch { await new Promise(r => setTimeout(r, 100)); }
  }
  assert.ok(ready, 'isolated headless session started');
  const created = JSON.parse(await run(['workspace', 'create', '--cwd', evidence, '--label', '外出接口测试', '--no-focus'])).result;
  const pane = created.root_pane.pane_id, tab = created.tab.tab_id;
  await run(['tab', 'rename', tab, '主对话']);
  const bytes = path.join(evidence, 'received.bin'); writeFileSync(bytes, '');
  const recorder = path.join(evidence, 'record.cjs');
  writeFileSync(recorder, `const fs = require('node:fs');
const cp = require('node:child_process');
process.stdin.setRawMode(true); process.stdin.resume();
let seq = 1;
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('HERDR_')));
function report() { cp.execFileSync('herdr', ['--session', ${JSON.stringify(name)}, 'pane', 'report-agent', ${JSON.stringify(pane)}, '--source', 'away-test', '--agent', 'codex', '--state', 'idle', '--seq', String(seq++)], {env}); }
report(); console.log('AWAY_RECORDER_READY');
process.stdin.on('data', b => { fs.appendFileSync(${JSON.stringify(bytes)}, b); if (b.includes(13) || b.includes(10)) report(); });
`);
  // All paths are single-quoted with shell escaping, never interpolated as shell code.
  const quote = (s: string) => "'" + s.replaceAll("'", "'\\''") + "'";
  await run(['pane', 'run', pane, `${quote(process.execPath)} ${quote(recorder)}`]);
  await run(['pane', 'wait-output', pane, '--match', 'AWAY_RECORDER_READY', '--timeout', '10000']);
  transcript.push({ session: name, pane, tab, agents: JSON.parse(await run(['agent', 'list'])) });
  // The other machines saved in herdr are not part of this session: the office reads them as offline, as a failed herdr call reads.
  const o = await awayOffice(t, { herdr: {
    run: async args => args[0] === '--machine' ? '' : run(args), act: async args => { const out = await run(args); return { ok: true, out }; }, sleep: ms => new Promise(r => setTimeout(r, ms)),
  } });
  const boss = await o.connect();
  const lines = () => readFileSync(bytes, 'utf8').split(/[\r\n]+/).filter(Boolean);
  async function checkpoint(label: string, state: string) {
    const status = o.status();
    assert.equal(status.state, state);
    assert.deepEqual(await (await fetch(o.base + '/away')).json(), status);
    await until(() => boss.inbox.filter(m => m.t === 'away').at(-1)?.status.state === state);
    transcript.push({ step: label, stateFile: status, http: '/away 200', broadcast: boss.inbox.filter(m => m.t === 'away').at(-1) });
  }
  await boss.send({ t: 'act', smoke: true }); await checkpoint('阳台抽烟', 'smoke');
  o.advance(42 * 60000); await o.idle(180000); await o.idle(1000);
  await checkpoint('碰键盘回来（空闲读数与时钟为假数据）', 'here');
  await boss.send({ t: 'away.out', pick: 'hour' }); await checkpoint('大门出门一小时', 'out');
  await boss.send({ t: 'away.ride' }); await checkpoint('车库骑车', 'ride');
  o.advance(6 * 60000); await boss.send({ t: 'away.back' }); await checkpoint('办公室操作回来', 'here');
  await o.idle(16 * 60000); await checkpoint('15 分钟空闲兜底（读数为假数据）', 'idle');
  const before = readFileSync(bytes);
  const other = await o.connect('Not The Boss'); await other.send({ t: 'away.ride' });
  assert.equal(o.status().state, 'idle'); assert.deepEqual(readFileSync(bytes), before);
  transcript.push({ step: '失败路径：非老板尝试骑车', stateFile: o.status(), receivedBytesUnchanged: true });
  // The pane does take text from the office: a letter arrives, and it is the only thing that ever did.
  const letter = await fetch(o.base + '/office/mailbox', { method: 'POST', headers: { origin: o.base, 'content-type': 'application/json' }, body: JSON.stringify({ text: '在场测试' }) });
  assert.equal(letter.status, 200);
  await until(() => lines().length >= 1);
  assert.deepEqual(lines(), ['来自办公室：在场测试']);
  transcript.push({ step: '投信口仍能发到同一窗格', received: lines() });
  writeFileSync(path.join(evidence, 'pane-screen.txt'), await run(['pane', 'read', pane, '--source', 'recent-unwrapped', '--lines', '100']));
  writeFileSync(path.join(evidence, 'received.hex'), readFileSync(bytes).toString('hex'));
});
