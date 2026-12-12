import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { cleanName, givenName, Namer, namingPrompt, parseNameReply, titleTopic, type NameInput, type Sighting } from '../src/server/herdr/naming.js';

const sight = (over: Partial<Sighting> = {}): Sighting => ({ key: 's1', name: 'mgr-acme', title: '排查录音漏字', workspace: 'acme 主仓', cwd: '/x', tail: async () => '最后几行', ...over });

test('a model reply becomes a name of 2 to 18 characters, or nothing', () => {
  assert.equal(parseNameReply('```json\n{"name":"录音漏字排查","reason":"x"}\n```'), '录音漏字排查');
  assert.equal(parseNameReply('{"tab":"Stream Deck 配置"}'), 'Stream Deck 配置');
  assert.equal(parseNameReply('{"name":null,"reason":"没有明确任务"}'), null);
  assert.equal(parseNameReply('抱歉，我无法判断'), null);
  assert.equal(cleanName('「录音漏字排查」'), '录音漏字排查');
  assert.equal(cleanName('好'), null);
  assert.equal(cleanName('一二三四五六七八九十一二三四五六七八九'), null, '19 characters is too long');
  assert.equal(cleanName('一二三四五六七八九十一二三四五六七八'), '一二三四五六七八九十一二三四五六七八');
});

test('the name a dispatcher gave the task with is used as it is, and a Chinese pane title stands in until there is one', () => {
  assert.equal(givenName('  acme   工程经理 '), 'acme 工程经理');
  assert.equal(givenName(undefined), undefined);
  assert.equal(titleTopic('读取并执行任务书 | feat-perf-zh'), undefined, 'a dispatched agent\'s opening title says nothing');
  assert.equal(titleTopic('读取并执行音频补标开发任务 | fix-1249'), '音频补标开发任务');
  assert.equal(titleTopic('Claude Code'), undefined, 'an English title is not a topic');
  assert.equal(titleTopic(''), undefined);
});

test('the prompt carries the evidence and the rules of herdr\'s Smart Rename', () => {
  const p = namingPrompt({ current: '旧名字', name: 'a', title: 'T', workspace: 'W', cwd: '/c', tail: 'TAIL' } satisfies NameInput);
  for (const part of ['现名：旧名字', '窗格标题：T', 'TAIL', '2 到 6 个汉字', '证据模糊']) assert.ok(p.includes(part), part);
});

test('an employee is named once, and named again only when his title changed and the last name is old enough', async () => {
  let clock = 1_000_000;
  const calls: NameInput[] = [];
  const namer = new Namer({ now: () => clock, minGapMs: 600_000, name: async (i) => (calls.push(i), calls.length === 1 ? '初始名字' : '更新名字') });
  namer.consider(sight());
  await namer.idle();
  assert.equal(namer.topic(sight()), '初始名字');
  assert.deepEqual([calls[0].title, calls[0].tail, calls[0].current], ['排查录音漏字', '最后几行', undefined]);
  // Same title, however long: not named again.
  clock += 3_600_000;
  namer.consider(sight());
  await namer.idle();
  assert.equal(calls.length, 1);
  // A new title but too soon after the last name.
  namer.consider(sight({ title: '新的事情' }));
  await namer.idle();
  assert.equal(calls.length, 2, 'an hour later it is old enough');
  assert.equal(calls[1].current, '初始名字', 'the model is told the name he has');
  clock += 1000;
  namer.consider(sight({ title: '又一件事' }));
  await namer.idle();
  assert.equal(calls.length, 2, 'one second after the last name is too soon');
  assert.equal(namer.topic(sight()), '更新名字');
});

test('a model that abstains keeps the name he has, and is not asked again for the same title', async () => {
  let clock = 0;
  let reply: string | null = '原来的名字';
  let calls = 0;
  const namer = new Namer({ now: () => clock, minGapMs: 10, name: async () => (calls++, reply) });
  namer.consider(sight());
  await namer.idle();
  clock += 100;
  reply = null;
  namer.consider(sight({ title: '别的标题' }));
  await namer.idle();
  assert.equal(namer.topic(sight()), '原来的名字');
  clock += 100;
  namer.consider(sight({ title: '别的标题' }));
  await namer.idle();
  assert.equal(calls, 2, 'the new title was looked at already');
});

test('a dispatched Chinese name is never overridden and the model is not asked', async () => {
  let calls = 0;
  const namer = new Namer({ name: async () => (calls++, '模型起的') });
  const s = sight({ displayAgent: '工程经理' });
  namer.consider(s);
  await namer.idle();
  assert.equal(namer.topic(s), '工程经理');
  assert.equal(calls, 0);
});

test('a failed naming is retried only after a pause, and names survive a restart', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'names-'));
  const file = path.join(dir, 'herdr', 'names.json');
  let clock = 0;
  let calls = 0;
  let reply: string | null = null;
  const make = () => new Namer({ file, now: () => clock, name: async () => (calls++, reply) });
  const a = make();
  a.consider(sight());
  await a.idle();
  a.consider(sight());
  await a.idle();
  assert.equal(calls, 1, 'not again straight away');
  clock += 3 * 60_000;
  reply = '录音漏字排查';
  a.consider(sight());
  await a.idle();
  assert.equal(calls, 2);
  const b = make();
  assert.equal(b.topic(sight()), '录音漏字排查', 'read back from names.json');
  b.consider(sight());
  await b.idle();
  assert.equal(calls, 2, 'and not named again');
});

test('a pane with no title yet is waited for, and only a few are named at once', async () => {
  let running = 0;
  let most = 0;
  const namer = new Namer({ concurrency: 2, name: async () => { running++; most = Math.max(most, running); await new Promise((r) => setTimeout(r, 15)); running--; return '某个主题'; } });
  namer.consider(sight({ key: 'blank', name: '', title: '' }));
  for (let i = 0; i < 6; i++) namer.consider(sight({ key: `k${i}` }));
  await namer.idle();
  assert.equal(namer.topic(sight({ key: 'blank' })), undefined);
  assert.equal(namer.topic(sight({ key: 'k5' })), '某个主题');
  assert.equal(most, 2);
});

test('generated handoff names do not suppress naming, even before a pane has a title', async () => {
  const calls: NameInput[] = [];
  const namer = new Namer({ name: async input => { calls.push(input); return '终端接入验证'; } });
  const s = sight({ name: 'handoff-ba2d81e3e4f34f46baf0', displayAgent: 'handoff-ba2d81e3e4f34f46baf0', title: '' });
  assert.equal(namer.topic(s), undefined, 'an opaque dispatch id is not a display name');
  namer.consider(s);
  await namer.idle();
  assert.equal(calls.length, 1);
  assert.equal(namer.topic(s), '终端接入验证');
});
