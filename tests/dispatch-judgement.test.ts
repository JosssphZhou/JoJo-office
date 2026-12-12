import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { readDispatches } from '../src/server/herdr/dispatches.js';
import { judgementSummary } from '../src/client/features/dispatch-judgement/logic.js';
import { setLanguage } from '../src/client/i18n/index.js';
import { StaffDetailsSource } from '../src/server/herdr/deliverables.js';

const sol = 'codex-cli:gpt-6.1-sol:high';
const opus = 'claude:claude-opus-5-5:high';

test('uncertain judgement uses the first same-task dispatch within ten minutes, across a new rerun decision', t => {
  const home = mkdtempSync(path.join(tmpdir(), 'judgement-task-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const file = path.join(home, 'events.jsonl');
  const uncertain = { type: 'decision', id: 'unsure-task', run_id: 'old-run', task_id: 'task', point: 'dispatch', ts: 1000, options: { [sol]: '修逻辑', [opus]: '改界面' }, jev_choice: sol, confidence: 0.48, disposition: 'handback' };
  const send = { type: 'dispatch', target: 'first-worker', task_id: 'task', run_id: 'new-run', caused_by: 'rerun', ts: 85000, actual: { executor: 'claude', model: 'claude-opus-5-5', effort: 'high' } };
  writeFileSync(file, [
    uncertain,
    { ...uncertain, id: 'latest-unsure', ts: 2000, confidence: 0.56 },
    { ...uncertain, id: 'rerun', run_id: 'new-run', ts: 3000, disposition: 'apply', confidence: 0.99 },
    { ...send, id: 'before', ts: 999, run_id: 'before', caused_by: 'unsure-task', target: 'before' },
    { ...send, id: 'other-task', task_id: 'different', ts: 4000, run_id: 'other', caused_by: 'unsure-task', target: 'other' },
    { ...send, id: 'later', ts: 90000, target: 'later-worker', run_id: 'later', caused_by: 'unsure-task' },
    { ...send, id: 'first' }, // Input order does not change which timestamp is first.
    { ...uncertain, id: 'late-unsure', task_id: 'late', ts: 1000 },
    { ...send, id: 'late-dispatch', task_id: 'late', ts: 601001, caused_by: 'late-unsure', run_id: 'late', target: 'late' },
    { ...uncertain, id: 'boundary-unsure', task_id: 'boundary', ts: 1000 },
    { ...send, id: 'boundary-dispatch', task_id: 'boundary', ts: 601000, caused_by: '', run_id: 'boundary', target: 'boundary' },
    { ...uncertain, id: 'no-follow-up', task_id: 'never-dispatched', ts: 1000 },
  ].map(r => JSON.stringify(r)).join('\n'));
  const sent = readDispatches(file);
  const first = sent.find(d => d.id === 'first')!;
  assert.equal(first.judgement?.id, 'latest-unsure');
  assert.equal(first.judgement?.confidence, 0.56);
  assert.equal(first.judgement?.actual?.model, 'claude-opus-5-5');
  assert.equal(first.recentJudgements?.find(d => d.id === 'unsure-task')?.actual?.model, 'claude-opus-5-5');
  for (const id of ['before', 'other-task', 'later', 'late-dispatch']) assert.equal(sent.find(d => d.id === id)?.judgement, undefined, id);
  assert.equal(sent.find(d => d.id === 'boundary-dispatch')?.judgement?.id, 'boundary-unsure');
  const noFollowUp = first.recentJudgements?.find(d => d.id === 'no-follow-up');
  assert.ok(noFollowUp, 'a decision without a later dispatch remains in recent judgements');
  assert.equal(noFollowUp.actual, undefined);
  setLanguage('zh-CN');
  assert.equal(judgementSummary(noFollowUp), '拿不准 0.48，尚未派发');
  assert.equal(judgementSummary(first.judgement!), '拿不准 0.56，经理定了 Claude Opus 5.5');
});

test('staff card receives a low-confidence judgement across runs linked by caused_by, not another judgement point', async t => {
  const home = mkdtempSync(path.join(tmpdir(), 'dispatch-judgement-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const root = path.join(home, 'tasks'), dir = path.join(root, '示例任务');
  mkdirSync(dir, { recursive: true });
  const taskfile = path.join(dir, '任务书.md');
  writeFileSync(taskfile, '示例');
  const book = path.join(home, 'book.json'), events = path.join(home, 'events.jsonl');
  writeFileSync(book, JSON.stringify({ worker: { name: 'worker', pane_id: 'w:p', session_id: 's1', taskfile, run_id: 'manager-run' } }));
  writeFileSync(events, [
    { type: 'decision', id: 'unsure', run_id: 'first-run', point: 'dispatch', ts: 1000, task_title: '示例任务', question: '派给谁？', options: { [sol]: '修复逻辑', [opus]: '界面开发' }, jev_choice: sol, confidence: 0.57, probabilities: { [sol]: 0.6, [opus]: 0.4 }, disposition: 'handback' },
    { type: 'decision', id: 'skill', run_id: 'manager-run', point: 'skill', options: { tdd: '先测试' }, jev_choice: 'tdd', confidence: 1 },
    { type: 'dispatch', id: 'sent', run_id: 'manager-run', caused_by: 'unsure', ts: 2000, target: 'worker', task: '示例任务', actual: { executor: 'claude', model: 'claude-opus-5-5', effort: 'high' } },
  ].map(r => JSON.stringify(r)).join('\n'));
  const source = new StaffDetailsSource({ book, events, roots: [root], session: async () => ({ model: 'claude-opus-5-5' }) });
  const staff = (await source.read([{ name: 'worker', pane_id: 'w:p', workspace_id: 'w', agent: 'claude', agent_status: 'working', agent_session: { value: 's1' } }])).get('w:p')!;
  assert.equal(staff.requestedModel, 'claude-opus-5-5');
  const judgement = staff.dispatchJudgement;
  assert.ok(judgement, 'the dispatch judgement reaches the employee card');
  assert.equal(judgement.confidence, 0.57);
  assert.equal(judgement.uncertain, true);
  assert.equal(judgement.choice, sol);
  assert.equal(judgement.runnerUp, opus);
  assert.equal(judgement.actual.model, 'claude-opus-5-5');
  assert.equal(judgement.options.find((o) => o.key === opus).probability, 0.4);
  assert.equal(staff.recentDispatchJudgements![0].id, 'unsure');
});


test('normal, manager override, absent and malformed judgements retain the observed assignment', t => {
  const home = mkdtempSync(path.join(tmpdir(), 'judgement-records-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const file = path.join(home, 'events.jsonl');
  const decision = { type: 'decision', id: 'first', run_id: 'same', point: 'dispatch', ts: 1, options: { [sol]: '修逻辑', [opus]: '改界面' }, jev_choice: sol, confidence: 0.98, probabilities: { [sol]: 0.8, [opus]: 0.2 }, disposition: 'apply' };
  const dispatch = { type: 'dispatch', target: 'worker', run_id: 'same', ts: 2, actual: { executor: 'codex-cli', model: 'gpt-6.1-sol', effort: 'high' } };
  writeFileSync(file, [decision, dispatch, { ...dispatch, run_id: 'override', caused_by: 'first', actual: { executor: 'claude', model: 'claude-opus-5-5', effort: 'high' } }, { ...dispatch, run_id: 'no-decision' }, { ...decision, id: 'bad', run_id: 'bad', confidence: 1.5 }, { ...dispatch, run_id: 'bad' }].map(r => JSON.stringify(r)).join('\n'));
  const [normal, override, absent, malformed] = readDispatches(file);
  assert.equal(normal.judgement?.confidence, 0.98);
  assert.equal(normal.judgement?.overridden, false);
  assert.equal(normal.judgement?.runnerUp, opus);
  assert.equal(override.judgement?.overridden, true);
  assert.equal(absent.model, 'gpt-6.1-sol');
  assert.equal(absent.judgement, undefined, 'no empty confidence or invented judgement');
  assert.equal(malformed.judgement, undefined, 'invalid confidence is unavailable');
  setLanguage('zh-CN');
  assert.equal(judgementSummary(normal.judgement!), 'Codex Sol，把握 0.98');
  assert.equal(judgementSummary(override.judgement!), '建议 Codex Sol，经理改为 Claude Opus 5.5；把握 0.98');
});

test('the building list contains the ten newest dispatch judgements and excludes private previews', t => {
  const home = mkdtempSync(path.join(tmpdir(), 'judgement-history-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const file = path.join(home, 'events.jsonl');
  const decisions = Array.from({ length: 13 }, (_, i) => ({ type: 'decision', id: `d${i}`, run_id: `r${i}`, ts: i + 1, point: 'dispatch', task_title: `任务 ${i}`, options: { [sol]: '逻辑', [opus]: '界面' }, confidence: 0.9, jev_choice: sol, probabilities: { [sol]: 0.9, [opus]: 0.1 }, state_preview: 'PRIVATE-PREVIEW', state_head: 'PRIVATE-HEAD', error: 'PRIVATE-ERROR' }));
  writeFileSync(file, [...decisions, { type: 'decision', id: 'not-dispatch', point: 'skill', ts: 100, options: { tdd: '测试' }, confidence: 1, jev_choice: 'tdd' }, { type: 'dispatch', target: 'worker', run_id: 'r12', actual: { model: 'gpt-6.1-sol', executor: 'codex-cli', effort: 'high' } }].map(r => JSON.stringify(r)).join('\n'));
  const [sent] = readDispatches(file);
  assert.deepEqual(sent.recentJudgements?.map(d => d.id), ['d12', 'd11', 'd10', 'd9', 'd8', 'd7', 'd6', 'd5', 'd4', 'd3']);
  assert.doesNotMatch(JSON.stringify(sent), /PRIVATE-/);
});
