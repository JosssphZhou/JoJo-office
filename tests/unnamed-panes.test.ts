import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { loadConfig } from '../src/server/config.js';
import { startServer } from '../src/server/server.js';
import { NO_FEATURES } from '../src/shared/features.js';
import { labelCopy } from '../src/client/features/label-layout/content.js';
import { setLanguage } from '../src/client/i18n/index.js';
import type { HerdrAgent } from '../src/server/herdr/mapping.js';

for (const owl of [false, true]) test(`only the recognized main pane is called 主对话 (owl ${owl ? 'on' : 'off'})`, async t => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'unnamed-panes-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const port = await new Promise<number>(resolve => {
    const socket = net.createServer();
    socket.listen(0, '127.0.0.1', () => {
      const p = (socket.address() as net.AddressInfo).port;
      socket.close(() => resolve(p));
    });
  });
  const book = path.join(home, 'book.json');
  writeFileSync(book, '{}');
  const cfg = loadConfig(['--home', home, '--port', String(port)]);
  cfg.source = 'herdr';
  let now = 1_000_000;
  const tabs = [{ tab_id: 'w1:t1', label: '主对话' }, { tab_id: 'w1:t2', label: '4' }];
  const agents = [
    { pane_id: 'w1:p1', workspace_id: 'w1', tab_id: 'w1:t1', agent: 'codex', agent_status: 'working', terminal_title_stripped: '用量统计' },
    { pane_id: 'w1:p2', workspace_id: 'w1', tab_id: 'w1:t2', agent: 'codex', agent_status: 'working', terminal_title_stripped: '用量统计' },
  ];
  const server = await startServer(cfg, {
    features: { ...NO_FEATURES, owl },
    herdr: {
      pollMs: 100_000, namer: null,
      projectsFile: path.join(home, 'none.toml'), eventsFile: path.join(home, 'none.jsonl'),
      details: { book, roots: [], session: async () => undefined },
      owl: { enabled: owl, book, now: () => now }, pulls: async () => [],
      run: async args => {
        if (args[0] === 'agent') return JSON.stringify({ result: { agents } });
        if (args[0] === 'workspace') return JSON.stringify({ result: { workspaces: [{ workspace_id: 'w1', label: '测试工作区' }] } });
        if (args[0] === 'tab') return JSON.stringify({ result: { tabs } });
        return 'isolated pane output';
      },
    },
  });
  t.after(() => server.shutdown());
  // Panes with no agent name sit on 其他, which goes when the last of them does (the lobby seats nobody).
  const workers = () => { const other = server.floors().find(f => f.id === 'herdr-other'); return other ? server.herdr.workers(other) : []; };
  const names = () => workers().map(w => w.name);
  const refresh = async () => { now += 10_001; await server.herdr.refresh(); };
  assert.deepEqual(names(), owl ? ['测试工作区'] : ['主对话', '测试工作区']);
  assert.equal(server.herdr.owl()?.worker.name, owl ? '主对话' : undefined);
  assert.equal(workers().find(w => w.name === '测试工作区')?.mainPane, false);
  assert.equal(workers().find(w => w.name === '测试工作区')?.topic, undefined, 'a pane title cannot replace its location name');
  const other = workers().find(w => w.name === '测试工作区')!;
  const card = await server.herdr.card(other.id);
  assert.deepEqual([card?.origName, card?.workspace, card?.tab], ['', '测试工作区', '4']);

  tabs[1].label = '  日志检查  ';
  await refresh();
  assert.ok(names().includes('日志检查'), 'a descriptive tab is used in full, after trimming');
  tabs[1].label = '  ';
  await refresh();
  assert.ok(names().includes('测试工作区'), 'a blank tab falls back to the workspace');
  tabs[1].label = '主对话';
  await refresh();
  assert.deepEqual(names(), ['测试工作区', '测试工作区'], 'ambiguous main tabs confer no main identity');
  assert.ok(workers().every(w => w.mainPane === false));
  assert.equal(server.herdr.owl(), null);

  tabs[0].label = '日志检查';
  tabs[1].label = '4';
  await refresh();
  assert.deepEqual(names(), ['日志检查', '测试工作区'], 'without a main tab or dispatcher, neither unnamed pane is the main chat');
  writeFileSync(book, JSON.stringify({ task: { notify_target: 'w1:p2', registered_at: '2026-10-03T00:00:00Z' } }));
  await refresh();
  assert.deepEqual(names(), owl ? ['日志检查'] : ['日志检查', '主对话'], 'the existing dispatcher fallback also works with the owl off');
  assert.equal(server.herdr.owl()?.worker.name, owl ? '主对话' : undefined);
  writeFileSync(book, '{}');
  agents.shift();
  await refresh();
  assert.deepEqual(names(), owl ? [] : ['主对话'], 'the existing sole-unnamed-pane fallback is preserved');
});

test('English overhead copy hides workspace fallbacks but keeps identical explicit pane and tab names', async t => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'workspace-label-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  t.after(() => setLanguage('zh-CN'));
  const port = await new Promise<number>(resolve => {
    const socket = net.createServer();
    socket.listen(0, '127.0.0.1', () => {
      const p = (socket.address() as net.AddressInfo).port;
      socket.close(() => resolve(p));
    });
  });
  const book = path.join(home, 'book.json');
  writeFileSync(book, '{}');
  const cfg = loadConfig(['--home', home, '--port', String(port)]);
  cfg.source = 'herdr';
  const tabs = [{ tab_id: 'w1:t1', label: '主对话' }, { tab_id: 'w1:t2', label: '2' }];
  const agents: HerdrAgent[] = [
    { pane_id: 'w1:p1', workspace_id: 'w1', tab_id: 'w1:t1', agent: 'codex' },
    { pane_id: 'w1:p2', workspace_id: 'w1', tab_id: 'w1:t2', agent: 'codex' },
  ];
  let workspace = 'acme';
  const server = await startServer(cfg, {
    features: NO_FEATURES,
    herdr: {
      pollMs: 100_000, namer: null,
      projectsFile: path.join(home, 'none.toml'), eventsFile: path.join(home, 'none.jsonl'),
      details: { book, roots: [], session: async () => undefined },
      owl: { enabled: false, book }, pulls: async () => [],
      run: async args => {
        if (args[0] === 'agent') return JSON.stringify({ result: { agents } });
        if (args[0] === 'workspace') return JSON.stringify({ result: { workspaces: [{ workspace_id: 'w1', label: workspace }] } });
        if (args[0] === 'tab') return JSON.stringify({ result: { tabs } });
        return 'isolated pane output';
      },
    },
  });
  t.after(() => server.shutdown());
  const other = server.floors().find(f => f.id === 'herdr-other')!;
  const id = server.herdr.workers(other).find(w => !w.mainPane)!.id;
  const employee = () => server.floors().flatMap(f => server.herdr.workers(f)).find(w => w.id === id)!;
  const check = (source: 'pane' | 'tab' | 'workspace', name: string) => {
    const w = employee();
    assert.equal(w.name, workspace, 'the full server identity remains unchanged');
    setLanguage('en');
    assert.deepEqual(labelCopy(w), { name, status: 'Idle', sentence: source === 'workspace' ? '' : 'acme' });
    assert.equal(w.nameSource, source);
    setLanguage('zh-CN');
    const { nameSource: _, ...legacy } = w;
    assert.deepEqual(labelCopy(w), labelCopy(legacy), 'Chinese copy ignores the new source field');
  };
  check('workspace', '');
  tabs[1].label = 'acme';
  await server.herdr.refresh();
  check('tab', 'acme');
  agents[1].name = 'acme';
  await server.herdr.refresh();
  check('pane', 'acme');
  agents[1].name = '';
  tabs[1].label = '  ';
  await server.herdr.refresh();
  check('workspace', '');
  // Workspace names must not return as role words or task sentences either.
  workspace = 'review';
  await server.herdr.refresh();
  check('workspace', '');
  setLanguage('en');
  assert.equal(labelCopy({ ...employee(), duty: 'dev' }).name, 'Dev', 'an explicit role still shows');
  assert.equal(labelCopy({ ...employee(), headLabel: { name: '员工卡片', task: '' } }).name, '员工卡片', 'an authored subject still shows');
  workspace = '日志检查';
  await server.herdr.refresh();
  check('workspace', '');
  const w = employee();
  setLanguage('zh-CN');
  assert.deepEqual(labelCopy({ ...w, headLabel: undefined }), { name: '日志检查', status: '待命', sentence: '日志检查' });
  workspace = '';
  await server.herdr.refresh();
  assert.deepEqual([employee().name, employee().nameSource], ['未命名窗格', 'fallback']);
  const main = server.herdr.workers(other).find(w => w.mainPane)!;
  assert.equal(main.nameSource, 'main');
  setLanguage('en');
  assert.equal(labelCopy(main).name, 'Main chat');
});
