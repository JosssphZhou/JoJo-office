import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import { BULI_ASLEEP, type BuliReply } from '../../shared/buli-chat.js';
import { childEnv } from '../workers/env.js';
import { resolveCommand } from '../workers/process.js';
import { BULI_EFFORT, BULI_MODEL, BULI_TIMEOUT_MS } from './config.js';
import { bubbleReply } from './reply.js';
import { haikuOn } from '../small-model.js';

/** What it says with no model to answer for it: a dog's noise. */
const BARKS = ['汪！', '汪汪！', '呜～', '嗷呜！', '汪？'];

const persona = readFileSync(new URL('./persona.md', import.meta.url), 'utf8');
let running = false;
const clip = (value: unknown) => typeof value === 'string' ? Array.from(value).slice(0, 200).join('') : '';

/** Only the owner route calls this. The process-wide slot is held until the child exits. */
export async function chatWithBuli(body: unknown): Promise<BuliReply> {
  const input = body && typeof body === 'object' ? body as Record<string, unknown> : {};
  const text = clip(input.text).trim();
  if (!text || running) return BULI_ASLEEP;
  if (!haikuOn()) return { reply: BARKS[Math.floor(Math.random() * BARKS.length)], asleep: false };
  running = true;
  const started = Date.now();
  let outcome = 'missing';
  try {
    const claude = resolveCommand(process.env.AGENT_OFFICE_BULI_CLAUDE || 'claude');
    if (!claude) return BULI_ASLEEP;
    const history = (Array.isArray(input.history) ? input.history.slice(-6) : []).flatMap(item => {
      if (!item || (item.from !== 'me' && item.from !== 'buli') || typeof item.text !== 'string') return [];
      return [{ from: item.from, text: clip(item.text) }];
    });
    const result = await run(claude, JSON.stringify({ history, text }));
    outcome = result.outcome;
    return result.reply ? { reply: result.reply, asleep: false } : BULI_ASLEEP;
  } catch {
    outcome = 'failed';
    return BULI_ASLEEP;
  } finally {
    running = false;
    console.log(`[buli-chat] ms=${Date.now() - started} result=${outcome}`);
  }
}

function run(claude: string, input: string): Promise<{ outcome: string; reply?: string }> {
  return new Promise(resolve => {
    let out = '';
    let failure: string | undefined;
    const child = spawn(claude, [
      '-p', '--model', BULI_MODEL, '--effort', BULI_EFFORT, '--output-format', 'json', '--system-prompt', persona,
      '--tools', '', '--setting-sources', '', '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}',
      '--disable-slash-commands', '--no-session-persistence', '--no-chrome',
    ], { cwd: os.tmpdir(), env: { ...childEnv(), MAX_THINKING_TOKENS: '0' }, stdio: ['pipe', 'pipe', 'ignore'] });
    const timer = setTimeout(() => { failure = 'timeout'; child.kill('SIGKILL'); }, BULI_TIMEOUT_MS);
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (data: string) => {
      if (failure) return;
      out += data;
      if (out.length > 64 * 1024) { failure = 'output-limit'; child.kill('SIGKILL'); }
    });
    child.on('error', () => { failure = 'spawn'; });
    child.on('close', code => {
      clearTimeout(timer);
      if (failure || code !== 0) return resolve({ outcome: failure ?? 'exit' });
      try {
        const result = JSON.parse(out);
        if (result.is_error) return resolve({ outcome: 'model-error' });
        const reply = typeof result.result === 'string' ? bubbleReply(result.result) : '';
        resolve(reply ? { outcome: 'success', reply } : { outcome: 'empty' });
      } catch { resolve({ outcome: 'invalid-output' }); }
    });
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}
