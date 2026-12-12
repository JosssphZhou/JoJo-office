import { JEV_MODEL, JEV_URL, keyFromEnv } from '../petmood/jev.js';

// Asking the decision model the pets use (server/petmood/jev.ts) which of the workers with their hands up
// to answer first. One multiple-choice question, the workers as its options. What it reads is each one's
// name over its head, its task, whether it develops or reviews, and how many minutes it has waited:
// nothing from its terminal, and no paths.

/** One worker with its hand up, as the model reads it. `key` is its option: A, B, C … */
export interface Waiter {
  key: string;
  name: string;
  task?: string;
  duty?: '开发' | '审查';
  waitedMin: number;
}

export interface FirstAnswer {
  /** The `key` of the one to answer first. */
  choice: string;
  confidence: number;
  /** Dollars, as the API reports it. */
  cost?: number;
}

/** Undefined when there is no key, so nothing was asked. Rejects when the model can't be reached or answers off the list. */
export type AskFirst = (waiters: Waiter[]) => Promise<FirstAnswer | undefined>;

/** What the model reads: one line per worker, longest wait first. */
export function stateOf(waiters: readonly Waiter[]): string {
  const line = (w: Waiter) => `${w.key}：${w.name}${w.task ? `，任务是${w.task}` : ''}${w.duty ? `，${w.duty}` : ''}，等了 ${w.waitedMin} 分钟。`;
  return [`举手等老板回复的员工有 ${waiters.length} 位：`, ...waiters.map(line)].join('\n');
}

export function questionOf(waiters: readonly Waiter[]) {
  return {
    first: {
      type: 'choice',
      instructions: '老板只能先回复一位，按紧急程度和影响面判断，先回复谁？',
      criteria: Object.fromEntries(waiters.map((w) => [w.key, `先回 ${w.key}。`])),
    },
  };
}

export function parseFirst(payload: unknown, waiters: readonly Waiter[]): FirstAnswer {
  const body = payload as { answers?: { first?: { choice?: unknown; confidence?: unknown } }; usage?: { cost?: unknown } };
  const a = body?.answers?.first;
  const choice = a?.choice;
  const confidence = a?.confidence;
  if (typeof choice !== 'string' || !waiters.some((w) => w.key === choice) || typeof confidence !== 'number' || !(confidence >= 0 && confidence <= 1)) throw new Error('no usable answer');
  const cost = body.usage?.cost;
  return { choice, confidence, ...(typeof cost === 'number' ? { cost } : {}) };
}

export interface AskOptions {
  url?: string;
  model?: string;
  key?: () => Promise<string | undefined>;
  timeoutMs?: number;
  fetch?: typeof fetch;
}

/** The real thing: one HTTPS request per question, with the pets' endpoint, model and key unless told otherwise. */
export function httpAskFirst(options: AskOptions = {}): AskFirst {
  const url = options.url ?? JEV_URL;
  const model = options.model ?? JEV_MODEL;
  const key = options.key ?? keyFromEnv();
  const timeoutMs = options.timeoutMs ?? 5000;
  const doFetch = options.fetch ?? fetch;
  return async (waiters) => {
    const token = await key();
    if (!token) return undefined;
    const res = await doFetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, state: stateOf(waiters), questions: questionOf(waiters) }),
      signal: AbortSignal.timeout(timeoutMs),
      redirect: 'error',
    });
    if (!res.ok) throw new Error(`answered ${res.status}`);
    return parseFirst(await res.json(), waiters);
  };
}
