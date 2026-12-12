import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { loadConfig } from '../src/server/config.js';
import { startServer } from '../src/server/server.js';
import type { WorkerInfo } from '../src/shared/protocol.js';
import { shortTitle, taskCardOf, titleOf } from '../src/client/shared/worker-title.js';
import { chipFor } from '../src/client/world/character/worker-badges.js';
import { fitLine } from '../src/client/world/toon.js';
import { titleStandIn } from '../src/server/herdr/naming.js';
import { setLanguage } from '../src/client/i18n/index.js';

const freePort = () => new Promise<number>((resolve) => {
  const s = net.createServer();
  s.listen(0, '127.0.0.1', () => {
    const port = (s.address() as net.AddressInfo).port;
    s.close(() => resolve(port));
  });
});

const EMOJI = /\p{Extended_Pictographic}/u;

test('what is over an employee\'s head: the dispatcher\'s label, else the made-up name, else the pane title, and the card says the same as the name tag', async (t) => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'office-card-title-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const cfg = loadConfig(['--home', home, '--password', 'fixture', '--port', String(await freePort())]);
  cfg.source = 'herdr';
  const agents = [
    { pane_id: 'w1:p1', workspace_id: 'w1', name: 'copy', agent: 'claude', agent_status: 'working', terminal_title_stripped: 'Update the dictionary', display_agent: '办公室文案整理' },
    { pane_id: 'w1:p2', workspace_id: 'w1', name: 'made', agent: 'claude', agent_status: 'working', terminal_title_stripped: 'Claude model update', agent_session: { value: 'sess-made' } },
    { pane_id: 'w1:p3', workspace_id: 'w1', name: 'plain', agent: 'claude', agent_status: 'working', terminal_title_stripped: 'Fix the login redirect' },
    { pane_id: 'w1:p4', workspace_id: 'w1', name: 'idle-one', agent: 'claude', agent_status: 'idle', terminal_title_stripped: 'Claude Code' },
    { pane_id: 'w1:p5', workspace_id: 'w1', name: 'bare', agent: 'claude', agent_status: 'working', terminal_title_stripped: 'Claude Code' },
  ];
  const office = await startServer(cfg, { herdr: {
    pollMs: 100_000,
    eventsFile: path.join(home, 'events.jsonl'),
    namer: async (i) => (i.name === 'made' ? '办公室本地化' : i.name === 'copy' ? '文案整理' : null),
    run: async (args) => {
      if (args[0] === 'agent') return JSON.stringify({ result: { agents } });
      if (args[0] === 'workspace') return JSON.stringify({ result: { workspaces: [{ workspace_id: 'w1', label: 'acme 主仓' }] } });
      return '';
    },
  } });
  t.after(() => office.shutdown());
  await new Promise((r) => setTimeout(r, 50));
  await office.herdr.refresh();
  const all = office.floors().find((f) => f.id === 'herdr-other')!;
  const by = (name: string) => office.herdr.workers(all).find((w) => w.name === name)!;
  assert.deepEqual([by('copy').topic, by('copy').task], ['文案整理', { name: '文案整理', summary: '办公室文案整理' }], 'the dispatcher\'s label, not the pane title');
  assert.deepEqual([by('made').topic, by('made').task?.name], ['办公室本地化', '办公室本地化'], 'the made-up name, not the pane title');
  assert.deepEqual([by('plain').topic, by('plain').task?.name], ['Fix the login redirect', 'Fix the login redirect'], 'no name at all: the pane title');
  assert.equal(by('idle-one').task, undefined, 'a card is for someone at work');
  assert.equal(by('bare').task?.name, 'bare', 'a pane title that says nothing is not a name: his herdr name stands in');

  // The card and the name tag over the same head say the same thing, whatever the card is for.
  for (const w of office.herdr.workers(all)) {
    if (!w.task) continue;
    const card = taskCardOf(w, 'Claude Code\u2003opus 5.5')!;
    assert.equal(card.name, titleOf(w), w.name);
    assert.ok(titleOf(w).startsWith(shortTitle(titleOf(w)).replace(/…$/, '')), `${w.name}: the tag is the start of the card's title`);
    assert.doesNotMatch(card.name, /Claude Code|opus/i, w.name);
    assert.notEqual(card.summary, 'acme 主仓');
    assert.ok(w.headLabel);
    assert.ok(w.headLabel.name.length <= 6);
    assert.doesNotMatch(w.headLabel.task, /…|agent-office|acme/);
  }
});

test('a task card never carries the engine in front of a herdr employee\'s task, but an office worker\'s keeps it', () => {
  setLanguage('zh-CN');
  const herdr = { kind: 'agent', createdBy: 'herdr', name: 'a', topic: '办公室文案整理', task: { name: 'Claude model update', summary: 'acme 主仓' } } as WorkerInfo;
  assert.deepEqual(taskCardOf(herdr, 'Claude Code\u2003opus 5.5'), { name: '办公室文案整理', summary: 'acme 主仓' });
  const own = { kind: 'agent', createdBy: 'me', name: 'b', task: { name: 'Fix it', summary: 'a/b' } } as WorkerInfo;
  assert.deepEqual(taskCardOf(own, 'Claude Code\u2003opus 5.5'), { name: 'Claude Code\u2003opus 5.5\u2003Fix it', summary: 'a/b' });
  assert.equal(taskCardOf({ ...own, task: undefined } as WorkerInfo, 'x'), undefined);
  // The subtitle is dropped when it only repeats the title (a pane with no name of its own is called after its workspace).
  assert.equal(taskCardOf({ ...herdr, topic: 'acme 主仓' } as WorkerInfo, 'x')?.summary, '');
});

test('a pane title that says nothing is not a name', () => {
  assert.equal(titleStandIn('Claude Code'), undefined);
  assert.equal(titleStandIn('π - replay'), undefined);
  assert.equal(titleStandIn('读取并执行任务书'), undefined);
  assert.equal(titleStandIn(''), undefined);
  assert.equal(titleStandIn('✳ Claude model update'), 'Claude model update');
  assert.equal(titleStandIn('Fix the login redirect | fix-1'), 'Fix the login redirect');
});

test('the status pill on a task card is words only', () => {
  setLanguage('zh-CN');
  for (const status of ['starting', 'idle', 'working', 'needs_input', 'done', 'exited', 'offline'] as const) {
    assert.doesNotMatch(chipFor(status, false, undefined)[0], EMOJI, status);
  }
  assert.equal(chipFor('working', false, undefined)[0], '在工作');
  assert.doesNotMatch(chipFor('working', true, undefined)[0], EMOJI, 'worktree deleted');
  assert.doesNotMatch(chipFor('idle', false, { number: 7, state: 'open' } as never)[0], EMOJI, 'pull request');
  assert.match(chipFor('idle', false, { number: 7, state: 'open' } as never)[0], /PR #7/);
});

test('a card title is one line: it shrinks a little to fit, then ends in an ellipsis', () => {
  const width = (px: number) => (s: string) => [...s].length * px;
  // 18 characters at 24px = 432: fits 440 only once shrunk from 30px (540).
  const shrunk = fitLine(width, '一二三四五六七八九十一二三四五六七八', 440, 30, 24);
  assert.deepEqual([shrunk.text, shrunk.size], ['一二三四五六七八九十一二三四五六七八', 24]);
  const fits = fitLine(width, '短标题', 440, 30, 24);
  assert.deepEqual([fits.text, fits.size], ['短标题', 30]);
  const cut = fitLine(width, '一二三四五六七八九十一二三四五六七八九十一二三四五六七八九十', 440, 30, 24);
  assert.equal(cut.size, 24);
  assert.match(cut.text, /…$/);
  assert.ok(([...cut.text].length) * 24 <= 440);
});

test('the main conversation\'s card is titled 主对话, whatever its pane was labelled (the owl opens it)', () => {
  setLanguage('zh-CN');
  assert.equal(titleOf({ name: '主对话', mainPane: true, headLabel: { name: '文件夹', task: '' }, topic: undefined }), '主对话');
  assert.equal(titleOf({ name: '雪鸮', mainPane: true, headLabel: { name: '文件夹', task: '' }, topic: '文件夹' }), '主对话');
  // Anyone else's still goes by its label.
  assert.equal(titleOf({ name: 'a01', mainPane: false, headLabel: { name: '文件夹', task: '' }, topic: undefined }), '文件夹');
});
