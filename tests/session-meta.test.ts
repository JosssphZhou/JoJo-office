import test from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { claudeMeta, codexMeta, logReader, piMeta } from '../src/server/herdr/session-meta.js';

const jsonl = (...rows: unknown[]) => rows.map((r) => JSON.stringify(r)).join('\n') + '\n';

test('a Claude log gives the last real assistant model and its effort, not the CLI notices', () => {
  const text = jsonl({ type: 'assistant', message: { model: 'claude-opus-5-5' }, effort: 'high' }, { type: 'assistant', message: { model: 'claude-fable-5-1' }, effort: 'medium' }, { type: 'assistant', message: { model: '<synthetic>' } }, { type: 'user' });
  assert.deepEqual(claudeMeta('{"cut off in the middle\n' + text), { model: 'claude-fable-5-1', effort: 'medium' });
  assert.equal(claudeMeta(jsonl({ type: 'user' })), undefined);
});

test('a Codex rollout gives the last turn_context, with its effort from either place it is written', () => {
  const text = jsonl({ type: 'turn_context', payload: { model: 'gpt-6-sol', effort: 'medium' } }, { type: 'event_msg' }, { type: 'turn_context', payload: { model: 'gpt-6-astra', collaboration_mode: { settings: { reasoning_effort: 'high' } } } });
  assert.deepEqual(codexMeta(text), { model: 'gpt-6-astra', effort: 'high' });
});

test('a pi session gives its last model change and thinking level', () => {
  const text = jsonl({ type: 'model_change', modelId: 'gpt-6-sol' }, { type: 'thinking_level_change', thinkingLevel: 'high' }, { type: 'model_change', modelId: 'gpt-6-astra' });
  assert.deepEqual(piMeta(text), { model: 'gpt-6-astra', effort: 'high' });
});

test('the log reader finds each agent’s log by its session, follows a switch of model, and reports nothing for a session it has no log for', async (t) => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'session-meta-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const claudeId = '11111111-1111-4111-8111-111111111111', codexId = '22222222-2222-4222-8222-222222222222';
  mkdirSync(path.join(home, '.claude/projects/-Users-x-项目'), { recursive: true });
  mkdirSync(path.join(home, '.codex/sessions/2026/10/02'), { recursive: true });
  const claudeLog = path.join(home, `.claude/projects/-Users-x-项目/${claudeId}.jsonl`);
  writeFileSync(claudeLog, jsonl({ type: 'assistant', message: { model: 'claude-opus-5-5' }, effort: 'high' }));
  writeFileSync(path.join(home, `.codex/sessions/2026/10/02/rollout-2026-10-02T10-00-00-${codexId}.jsonl`), jsonl({ type: 'turn_context', payload: { model: 'gpt-6-astra', effort: 'high' } }));
  const piLog = path.join(home, 'pi.jsonl');
  writeFileSync(piLog, jsonl({ type: 'model_change', modelId: 'gpt-6-sol' }, { type: 'thinking_level_change', thinkingLevel: 'low' }));
  const read = logReader(home);
  const agent = (kind: string, value: string) => ({ agent: kind, agent_session: { value }, pane_id: 'p', workspace_id: 'w' });
  assert.deepEqual(await read(agent('claude', claudeId)), { model: 'claude-opus-5-5', effort: 'high' });
  assert.deepEqual(await read(agent('codex', codexId)), { model: 'gpt-6-astra', effort: 'high' });
  assert.deepEqual(await read(agent('pi', piLog)), { model: 'gpt-6-sol', effort: 'low' });
  assert.equal(await read(agent('claude', '33333333-3333-4333-8333-333333333333')), undefined, 'no log for that session: not reported');
  assert.equal(await read({ ...agent('custom', claudeId) }), undefined, 'only the agents whose logs are known');
  // Switching model inside the same session shows up once the answer's time is up.
  const later = Date.now() + 11_000;
  const realNow = Date.now;
  Date.now = () => later;
  t.after(() => { Date.now = realNow; });
  appendFileSync(claudeLog, jsonl({ type: 'assistant', message: { model: 'claude-fable-5-1' }, effort: 'low' }));
  assert.deepEqual(await read(agent('claude', claudeId)), { model: 'claude-fable-5-1', effort: 'low' });
});
