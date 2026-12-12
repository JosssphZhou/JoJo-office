import { signedCookie } from './support/visitor-auth.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import WebSocket from 'ws';
import { loadConfig } from '../src/server/config.js';
import { startServer } from '../src/server/server.js';
import { NO_FEATURES } from '../src/shared/features.js';
import { ROOF } from '../src/shared/rooftop.js';
import { CASTLE_FLOOR } from '../src/shared/castle.js';

const freePort = () => new Promise<number>(resolve => {
  const s = net.createServer();
  s.listen(0, '127.0.0.1', () => { const port = (s.address() as net.AddressInfo).port; s.close(() => resolve(port)); });
});

test('the owl terminal streams and accepts input on all four floors, and survives the elevator without reopening', async t => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'office-owl-live-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const repo = path.join(home, 'repo');
  mkdirSync(repo);
  execFileSync('git', ['init', '-q'], { cwd: repo });
  const cfg = loadConfig(['--home', path.join(home, 'state'), '--port', String(await freePort())]);
  cfg.source = 'herdr';
  const acts: string[][] = [];
  let screen = 'LIVE MAIN';
  const office = await startServer(cfg, {
    publicDir: home, features: { ...NO_FEATURES, owl: true },
    herdr: {
      pollMs: 100_000, namer: null, projectsFile: path.join(home, 'none.toml'), eventsFile: path.join(home, 'none.jsonl'),
      owl: { enabled: true, book: path.join(home, 'none.json') },
      run: async args => {
        if (args[0] === 'agent') return JSON.stringify({ result: { agents: [
          { pane_id: 'w1:pM', workspace_id: 'w1', tab_id: 'w1:tM', agent: 'claude', agent_status: 'idle', cwd: repo },
          { pane_id: 'w1:p1', workspace_id: 'w1', name: 'test', agent: 'codex', agent_status: 'working', cwd: repo },
        ] } });
        if (args[0] === 'workspace') return JSON.stringify({ result: { workspaces: [{ workspace_id: 'w1', label: 'Test' }] } });
        if (args[0] === 'tab') return JSON.stringify({ result: { tabs: [{ tab_id: 'w1:tM', label: '主对话' }] } });
        return '';
      },
      act: async args => { acts.push(args); screen = `LIVE ${args.at(-1)}`; return { ok: true, out: '' }; },
      size: async () => ({ cols: 80, rows: 24 }),
      observe: (_pane, frame) => {
        const timer = setInterval(() => frame({ data: screen, cols: 80, rows: 24, full: true }), 20);
        return () => clearInterval(timer);
      },
    },
  });
  t.after(() => office.shutdown());
  const base = `http://127.0.0.1:${cfg.port}`;
  const ws = new WebSocket(base.replace('http', 'ws') + '/ws', { origin: base, headers: { cookie: await signedCookie(base, office) } });
  t.after(() => ws.terminate());
  const inbox: any[] = [];
  ws.on('message', raw => inbox.push(JSON.parse(raw.toString())));
  const until = async (fn: () => boolean, what: string) => {
    const end = Date.now() + 1500;
    while (!fn() && Date.now() < end) await new Promise(r => setTimeout(r, 10));
    assert.ok(fn(), what);
  };
  const send = (msg: object) => ws.send(JSON.stringify(msg));
  await until(() => inbox.some(m => m.t === 'welcome'), 'welcome');
  const id = office.herdr.owlId()!;
  assert.ok(id, 'a real discovered main conversation');
  const lobby = office.floors().find(f => f.id === 'herdr-all')!.id;
  const project = office.floors().find(f => f.def.name === 'repo')!.id;
  let currentFloor = inbox.find(m => m.t === 'welcome').floor;
  const go = async (floor: string) => {
    inbox.length = 0;
    if (currentFloor === floor) return;
    send({ t: 'floor.go', floor });
    await until(() => inbox.some(m => m.t === 'floor.enter' && m.floor === floor), `arrived at ${floor}`);
    currentFloor = floor;
  };
  const type = async (text: string) => {
    const before = acts.length;
    send({ t: 'live.input', workerId: id, data: text });
    await until(() => acts.length > before, `input reaches the main pane: ${text}`);
    assert.deepEqual(acts.at(-1), ['pane', 'send-text', 'w1:pM', text]);
    await until(() => inbox.some(m => m.t === 'live.frame' && m.workerId === id && m.data.includes(text)), 'live output reflects the input');
  };
  for (const floor of [lobby, project, CASTLE_FLOOR, ROOF]) await t.test(`open and type on ${floor}`, async () => {
    send({ t: 'live.close' });
    await go(floor);
    send({ t: 'live.open', workerId: id });
    await until(() => inbox.some(m => m.workerId === id && ['live.frame', 'live.closed'].includes(m.t)), 'terminal answers');
    assert.equal(inbox.find(m => m.workerId === id && m.t === 'live.closed'), undefined, 'main conversation must not report Terminal disconnected');
    await type(`from ${floor}`);
  });
  await t.test('an open main conversation keeps its stream and keyboard through the elevator', async () => {
    await go(project);
    send({ t: 'live.open', workerId: id });
    await until(() => inbox.some(m => m.t === 'live.frame' && m.workerId === id), 'main terminal ready before riding');
    await type('before elevator');
    await go(ROOF);
    await type('on rooftop without reopening');
    await go(lobby);
    await type('back in lobby without reopening');
    assert.ok(!inbox.some(m => m.t === 'live.closed' && m.workerId === id));
  });
  await t.test('an ordinary employee loses access after leaving their project floor', async () => {
    await go(project);
    send({ t: 'live.open', workerId: 'h-test' });
    await until(() => inbox.some(m => m.t === 'live.frame' && m.workerId === 'h-test'), 'employee terminal opens');
    await go(ROOF);
    const before = acts.length;
    send({ t: 'live.input', workerId: 'h-test', data: 'must not reach employee' });
    send({ t: 'live.open', workerId: 'h-test' });
    await until(() => inbox.some(m => m.t === 'live.closed' && m.workerId === 'h-test'), 'cross-floor employee access refused');
    assert.equal(acts.length, before);
    assert.ok(!inbox.some(m => m.t === 'live.frame' && m.workerId === 'h-test'));
  });
});

test('a live desk terminal streams its pane and sends text and special keys through herdr in order', async t => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'office-live-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const cfg = loadConfig(['--home', home, '--password', 'fixture', '--port', String(await freePort())]);
  cfg.source = 'herdr';
  const acts: string[][] = [];
  let stopped = 0;
  const office = await startServer(cfg, { publicDir: home, herdr: {
    pollMs: 100_000, namer: null, eventsFile: path.join(home, 'events.jsonl'),
    run: async args => args[0] === 'agent'
      ? JSON.stringify({ result: { agents: [{ name: 'test', pane_id: 'w1:p1', workspace_id: 'w1', agent: 'codex', agent_status: 'working' }] } })
      : args[0] === 'workspace' ? JSON.stringify({ result: { workspaces: [{ workspace_id: 'w1', label: 'Test' }] } }) : '',
    act: async args => { acts.push(args); return { ok: true, out: '' }; },
    observe: (_pane, onFrame, _onClose) => {
      queueMicrotask(() => onFrame({ data: '\x1b[32mLIVE\x1b[0m', cols: 80, rows: 24, full: true }));
      return () => { stopped++; };
    },
  } });
  t.after(() => office.shutdown());
  const base = `http://127.0.0.1:${cfg.port}`;
  const ws = new WebSocket(base.replace('http', 'ws') + '/ws', { origin: base, headers: { cookie: await signedCookie(base, office) } });
  t.after(() => ws.terminate());
  const inbox: any[] = [];
  ws.on('message', raw => inbox.push(JSON.parse(raw.toString())));
  await new Promise<void>((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject); });
  const until = async (fn: () => boolean) => {
    const end = Date.now() + 1500;
    while (!fn() && Date.now() < end) await new Promise(r => setTimeout(r, 10));
    assert.ok(fn(), 'expected live terminal response');
  };
  const send = (msg: object) => ws.send(JSON.stringify(msg));
  await until(() => inbox.some(m => m.t === 'welcome'));
  send({ t: 'act' });
  send({ t: 'live.open', workerId: 'h-test' });
  await until(() => inbox.some(m => m.t === 'live.frame'));
  assert.ok(!inbox.some(m => m.t === 'toast'), 'opening a window sends a presence act, which the observer must not refuse');
  assert.equal(inbox.find(m => m.t === 'live.frame').data, '\x1b[32mLIVE\x1b[0m');
  send({ t: 'live.input', workerId: 'h-test', data: '中文 hello\r\x1b\x03\x1b[A\x1b[B\x1b[C\x1b[D\t\x7f' });
  await until(() => acts.length === 10);
  assert.deepEqual(acts, [
    ['pane', 'send-text', 'w1:p1', '中文 hello'],
    ...['enter', 'esc', 'ctrl+c', 'up', 'down', 'right', 'left', 'tab', 'backspace'].map(k => ['pane', 'send-keys', 'w1:p1', k]),
  ]);
  send({ t: 'live.close' });
  await until(() => stopped === 1);
  send({ t: 'live.input', workerId: 'h-test', data: 'do not type' });
  await new Promise(r => setTimeout(r, 50));
  assert.equal(acts.length, 10, 'closing revokes keyboard access');
  send({ t: 'live.watch', workerIds: ['h-test'] });
  await until(() => inbox.some(m => m.t === 'screen'));
  send({ t: 'live.input', workerId: 'h-test', data: 'preview is read only' });
  send({ t: 'live.open', workerId: 'w1:p1' });
  await until(() => inbox.some(m => m.t === 'live.closed' && m.workerId === 'w1:p1'));
  assert.equal(acts.length, 10, 'watching and raw pane ids grant no input authority');
  send({ t: 'live.open', workerId: 'h-test' });
  send({ t: 'live.input', workerId: 'h-test', data: 'partial text\x1b[99~' });
  await until(() => inbox.some(m => m.t === 'live.closed' && m.reason === 'input'));
  assert.equal(acts.length, 10, 'unsupported keys reject the whole input without partial typing');
  send({ t: 'live.watch', workerIds: [] });
  await until(() => stopped === 2);
});

test('the wheel goes through a herdr controller of the pane\'s own size, typing comes back to the bottom first, and closing puts the pane back', async t => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'office-live-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const cfg = loadConfig(['--home', home, '--password', 'fixture', '--port', String(await freePort())]);
  cfg.source = 'herdr';
  let away = 0, size: { cols: number; rows: number } | undefined = { cols: 149, rows: 49 };
  const log: string[] = [];
  const observed: unknown[] = [];
  const controls: { pane: string; size: unknown }[] = [];
  const office = await startServer(cfg, { publicDir: home, herdr: {
    pollMs: 100_000, namer: null, eventsFile: path.join(home, 'events.jsonl'),
    run: async args => {
      if (args[0] === 'agent') return JSON.stringify({ result: { agents: [{ name: 'test', pane_id: 'w1:p1', workspace_id: 'w1', agent: 'claude', agent_status: 'working' }] } });
      if (args[0] === 'workspace') return JSON.stringify({ result: { workspaces: [{ workspace_id: 'w1', label: 'Test' }] } });
      if (args[0] === 'pane' && args[1] === 'get') return JSON.stringify({ result: { pane: { scroll: { offset_from_bottom: away, max_offset_from_bottom: 200, viewport_rows: 49 } } } });
      return '';
    },
    act: async args => { log.push(args.slice(1).join(' ')); return { ok: true, out: '' }; },
    size: async () => size,
    observe: (_pane, onFrame, _onClose, at) => { observed.push(at); queueMicrotask(() => onFrame({ data: 'SCREEN', cols: at?.cols ?? 80, rows: at?.rows ?? 24, full: true })); return () => {}; },
    control: (pane, at) => {
      controls.push({ pane, size: at });
      return {
        send: cmd => {
          log.push(JSON.stringify(cmd));
          if (cmd.type === 'terminal.scroll') away = Math.max(0, away + (cmd.direction === 'up' ? cmd.lines : -cmd.lines));
        },
        stop: () => log.push('release'),
      };
    },
  } });
  t.after(() => office.shutdown());
  const base = `http://127.0.0.1:${cfg.port}`;
  const ws = new WebSocket(base.replace('http', 'ws') + '/ws', { origin: base, headers: { cookie: await signedCookie(base, office) } });
  t.after(() => ws.terminate());
  const inbox: any[] = [];
  ws.on('message', raw => inbox.push(JSON.parse(raw.toString())));
  await new Promise<void>((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject); });
  const until = async (fn: () => boolean, what = 'expected live terminal response') => {
    const end = Date.now() + 2000;
    while (!fn() && Date.now() < end) await new Promise(r => setTimeout(r, 10));
    assert.ok(fn(), what);
  };
  const send = (msg: object) => ws.send(JSON.stringify(msg));
  await until(() => inbox.some(m => m.t === 'welcome'));
  send({ t: 'live.scroll', workerId: 'h-test', lines: -3 });
  await new Promise(r => setTimeout(r, 80));
  assert.equal(controls.length, 0, 'a connection without the terminal open cannot scroll the pane');
  send({ t: 'live.open', workerId: 'h-test' });
  await until(() => inbox.some(m => m.t === 'live.frame'));
  assert.deepEqual(observed[0], { cols: 149, rows: 49 }, 'the stream is the pane\'s own size, so nothing is cropped');
  assert.deepEqual([inbox.find(m => m.t === 'live.frame').cols, inbox.find(m => m.t === 'live.frame').rows], [149, 49]);
  send({ t: 'live.scroll', workerId: 'h-test', lines: -3 });
  await until(() => inbox.some(m => m.t === 'live.scrolled' && m.away === 3), 'the page hears how far up the pane is');
  assert.deepEqual(controls, [{ pane: 'w1:p1', size: { cols: 149, rows: 49 } }], 'the controller holds the pane at its own size and never resizes it');
  assert.deepEqual(log, ['{"type":"terminal.scroll","direction":"up","lines":3}']);
  send({ t: 'live.input', workerId: 'h-test', keys: ['esc'] });
  await until(() => log.includes('send-keys w1:p1 esc'));
  assert.deepEqual(log.slice(1), ['{"type":"terminal.scroll","direction":"down","lines":3}', 'send-keys w1:p1 esc'], 'typing comes back to the bottom first, as herdr does');
  await until(() => inbox.some(m => m.t === 'live.scrolled' && m.away === 0));
  send({ t: 'live.scroll', workerId: 'h-test', lines: -5 });
  await until(() => away === 5);
  send({ t: 'live.scroll', workerId: 'h-test', bottom: true });
  await until(() => away === 0, 'back to latest goes down exactly as far as the pane is up');
  assert.equal(log.at(-1), '{"type":"terminal.scroll","direction":"down","lines":5}');
  send({ t: 'live.scroll', workerId: 'h-test', lines: -4 });
  await until(() => away === 4);
  send({ t: 'live.close' });
  await until(() => log.at(-1) === 'release');
  assert.equal(away, 0, 'closing scrolls the pane back to where it was, so Ghostty is not left scrolled up');
  assert.equal(log.at(-2), '{"type":"terminal.scroll","direction":"down","lines":4}');
  const before = log.length;
  send({ t: 'live.scroll', workerId: 'h-test', lines: -2 });
  await new Promise(r => setTimeout(r, 80));
  assert.equal(log.length, before, 'a closed terminal cannot scroll');
  size = undefined;
  send({ t: 'live.open', workerId: 'h-test' });
  await until(() => inbox.filter(m => m.t === 'live.frame').length >= 2);
  const started = controls.length;
  send({ t: 'live.scroll', workerId: 'h-test', lines: -2 });
  await new Promise(r => setTimeout(r, 80));
  assert.equal(controls.length, started, 'without the pane\'s exact size no controller starts, so the pane is never resized');
});

test('keys sent by name go to herdr; a bad one stops the input without typing anything', async t => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'office-live-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const cfg = loadConfig(['--home', home, '--password', 'fixture', '--port', String(await freePort())]);
  cfg.source = 'herdr';
  const acts: string[][] = [];
  const office = await startServer(cfg, { publicDir: home, herdr: {
    pollMs: 100_000, namer: null, eventsFile: path.join(home, 'events.jsonl'),
    run: async args => args[0] === 'agent'
      ? JSON.stringify({ result: { agents: [{ name: 'test', pane_id: 'w1:p1', workspace_id: 'w1', agent: 'codex', agent_status: 'working' }] } })
      : args[0] === 'workspace' ? JSON.stringify({ result: { workspaces: [{ workspace_id: 'w1', label: 'Test' }] } }) : '',
    act: async args => { acts.push(args); return { ok: true, out: '' }; },
    size: async () => ({ cols: 80, rows: 24 }),
    observe: (_pane, onFrame) => { queueMicrotask(() => onFrame({ data: 'X', cols: 80, rows: 24, full: true })); return () => {}; },
  } });
  t.after(() => office.shutdown());
  const base = `http://127.0.0.1:${cfg.port}`;
  const ws = new WebSocket(base.replace('http', 'ws') + '/ws', { origin: base, headers: { cookie: await signedCookie(base, office) } });
  t.after(() => ws.terminate());
  const inbox: any[] = [];
  ws.on('message', raw => inbox.push(JSON.parse(raw.toString())));
  await new Promise<void>((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject); });
  const until = async (fn: () => boolean) => {
    const end = Date.now() + 1500;
    while (!fn() && Date.now() < end) await new Promise(r => setTimeout(r, 10));
    assert.ok(fn(), 'expected live terminal response');
  };
  const send = (msg: object) => ws.send(JSON.stringify(msg));
  await until(() => inbox.some(m => m.t === 'welcome'));
  send({ t: 'live.open', workerId: 'h-test' });
  await until(() => inbox.some(m => m.t === 'live.frame'));
  send({ t: 'live.input', workerId: 'h-test', keys: ['shift+tab', 'alt+b', 'pageup'] });
  await until(() => acts.length === 2);
  assert.deepEqual(acts, [['pane', 'send-keys', 'w1:p1', 'shift+tab', 'alt+b'], ['pane', 'send-text', 'w1:p1', '\x1b[5~']]);
  send({ t: 'live.input', workerId: 'h-test', keys: ['a', 'prefix+c'] });
  await until(() => inbox.some(m => m.t === 'live.closed' && m.reason === 'input'));
  assert.equal(acts.length, 2);
});
