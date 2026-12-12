// Only the disposable instance imports this simulated pane. The real counselor still reads a
// transcript and issues its usual commands, but every command here stays in this process.
import { appendFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import type { CounselorOptions } from '../../src/server/counselor/index.js';
import type { DeskHost } from '../../src/server/herdr/desk.js';

export function verificationCounselor(home: string) {
  const agent = 'verify-counselor';
  const pane = 'verify:counselor';
  const session = '00000000-0000-4000-8000-000000000001';
  const transcripts = path.join(home, 'counselor');
  mkdirSync(transcripts, { recursive: true });
  const file = path.join(transcripts, `${session}.jsonl`);
  let sequence = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const append = (type: 'user' | 'assistant', text: string) => appendFileSync(file, JSON.stringify({
    type, uuid: `verify-${++sequence}`, message: { role: type, content: [{ type: 'text', text }] },
  }) + '\n');
  append('assistant', '你好，我在。想聊些什么？');

  const host: DeskHost = {
    async read(args) {
      if (args[0] === 'agent' && args[1] === 'list') return JSON.stringify({ result: { agents: [{ name: agent, pane_id: pane, agent_status: timer ? 'blocked' : 'idle', agent_session: { value: session } }] } });
      if (args[0] === 'agent' && args[1] === 'get' && args[2] === pane) return JSON.stringify({ result: { agent: { agent_status: timer ? 'working' : 'idle', state_change_seq: sequence } } });
      throw new Error(`Unsupported simulated counselor read: ${args.join(' ')}`);
    },
    async act(args) {
      if (args[0] !== 'agent' || args[1] !== 'prompt' || args[2] !== pane || !args[3]) throw new Error('Unsupported simulated counselor action');
      append('user', args[3]);
      timer = setTimeout(() => {
        append('assistant', '我在，慢慢说。');
        timer = undefined;
      }, 1500);
      return { ok: true, out: '' };
    },
    // A simulated pane's state moves immediately; no terminal-settling delay is needed.
    sleep: async () => {},
  };
  return {
    options: { agent, transcripts, host, pollMs: 100 } satisfies CounselorOptions,
    stop: () => clearTimeout(timer),
  };
}
