import { execFile } from 'node:child_process';
import { CAT_ORDER_ACTS, DOG_ORDER_ACTS, PET_MOODS, type PetMood, type PetPlace } from '../../shared/petmood.js';
import { briefOf, type OfficeFacts } from './facts.js';

// Asking JEV (the decision model the office's dispatcher uses) how the pets feel. Its API takes a state
// and multiple-choice questions and answers each with a choice, the odds of every choice and how sure it
// is. It doesn't write prose, so every answer here is a pick from a list. One request carries all six
// questions: a mood, an act and a place for each pet.

export const JEV_URL = 'https://openrouter.ai/api/alpha/decisions';
export const JEV_MODEL = 'typesafe/jev-1.13';

/** What a pet was told to do, and how sure JEV was of the mood. */
export interface PetVerdict {
  mood: PetMood;
  act: string;
  place: PetPlace;
  confidence: number;
  /** The mood JEV weighed next, when it was within 0.2 of the pick. */
  runnerUp?: PetMood;
}

export interface Verdict {
  dog: PetVerdict;
  cat: PetVerdict;
  /** Dollars, as the API reports it. */
  cost?: number;
}

/** Asks JEV about one state of the office. Rejects when it can't be reached or doesn't answer in time. */
export type AskJev = (facts: OfficeFacts) => Promise<Verdict>;

const MOODS: Record<PetMood, string> = {
  calm: '平静：办公室一切照常，没有特别的事，也不太忙。',
  happy: '开心：最近有任务交回，事情顺利，没有人在等，但最近 10 分钟没有合并 PR。',
  worried: '担心：有员工举手等老板回复很久，或者测试、构建失败了。',
  bored: '无聊：白天里很久没有员工在忙，办公室冷清。',
  sleepy: '困：深夜或凌晨，或者很久没有人干活，办公室一片安静。',
  excited: '兴奋：最近 10 分钟合并了 PR，或者连续交回了两项以上。',
};

const PLACES: Record<PetPlace, string> = {
  stay: '留在原地：没有特别的理由去别处。',
  waiting_desk: '去举手等回复最久的员工桌边陪着：只有员工在等老板时才选。',
  busy_desk: '去一位正在忙的员工桌边陪着：有人在干活，而且没有人在等。',
  door: '去门口等老板：老板很久没来，在等他回来。',
  boss_office: '去老板的小办公室：有人在里面，或者想靠近老板。',
  sofa: '去沙发休息：想放松、想睡一会儿。',
  server_room: '去机房守着机器：深夜，或者测试、构建失败了。',
};

const DOG_ACTS: Record<string, string> = {
  stand: '站着，留意周围：平静，没有特别的事。',
  sit: '坐着，安静地看着：有点担心，在等什么。',
  lie: '趴下：担心地守着，或者放松休息。',
  nap: '蜷起来睡觉：困，或者深夜。',
  sniff: '低头到处嗅：无聊，闲着没事。',
  wag: '摇尾巴：开心，高兴。',
  bark: '叫：只有员工举手等回复很久时才选。',
  zoom: '绕着跑几圈：兴奋，刚有喜事。',
};

const CAT_ACTS: Record<string, string> = {
  sleep: '睡觉：困，或者深夜，或者安心。',
  sit: '坐起来观察：有点担心，或者平静地看着。',
  groom: '舔毛：无聊，或者放松。',
  stretch: '伸懒腰：刚醒，或者轻松。',
  purr: '打呼噜：开心，满足。',
  sniff: '低头嗅：无聊，闲逛。',
  zoom: '绕着跑几圈：兴奋，刚有喜事。',
};

const PERSONA = {
  dog: '不理是办公室里的长毛柯基，热情黏人，情绪外露，爱跑动，最关心有没有人需要帮忙。',
  cat: '卡皮是办公室里的银色缅因猫，独立慵懒，情绪内敛，平时爱睡觉和在高处观察，但遇上合并这样的大喜事也会撒欢跑几圈。',
};

type Question = { type: 'choice'; instructions: string; criteria: Record<string, string> };

/** The six questions for this state: only the places this floor has, only the acts the pet has. */
export function questionsFor(places: readonly PetPlace[]): Record<string, Question> {
  const only = (list: readonly string[], all: Record<string, string>) => Object.fromEntries(list.map((k) => [k, all[k]]));
  const out: Record<string, Question> = {};
  for (const pet of ['dog', 'cat'] as const) {
    const acts = pet === 'dog' ? only(DOG_ORDER_ACTS, DOG_ACTS) : only(CAT_ORDER_ACTS, CAT_ACTS);
    out[`${pet}_mood`] = { type: 'choice', instructions: `${PERSONA[pet]}根据办公室状态，它此刻最可能是什么情绪？`, criteria: { ...MOODS } };
    out[`${pet}_act`] = { type: 'choice', instructions: `${PERSONA[pet]}根据办公室状态，它此刻最可能在做什么？`, criteria: acts };
    out[`${pet}_place`] = { type: 'choice', instructions: `${PERSONA[pet]}根据办公室状态，它此刻最可能待在哪里？`, criteria: only(places, PLACES) };
  }
  return out;
}

interface Answer {
  choice: string;
  confidence: number;
  probabilities?: Record<string, number>;
}

function answerOf(answers: Record<string, Answer | undefined>, key: string, allowed: readonly string[]): Answer {
  const a = answers[key];
  if (!a || typeof a.choice !== 'string' || !allowed.includes(a.choice) || typeof a.confidence !== 'number' || !(a.confidence >= 0 && a.confidence <= 1)) throw new Error(`no usable answer for ${key}`);
  return a;
}

/** Reads a decisions response into one verdict per pet; throws when an answer is missing or isn't on the list. */
export function parseVerdict(payload: unknown, places: readonly PetPlace[]): Verdict {
  const body = payload as { answers?: Record<string, Answer | undefined>; usage?: { cost?: unknown } };
  const answers = body?.answers;
  if (!answers || typeof answers !== 'object') throw new Error('no answers');
  const pet = (name: 'dog' | 'cat'): PetVerdict => {
    const mood = answerOf(answers, `${name}_mood`, PET_MOODS);
    const act = answerOf(answers, `${name}_act`, name === 'dog' ? DOG_ORDER_ACTS : CAT_ORDER_ACTS);
    const place = answerOf(answers, `${name}_place`, places);
    const next = Object.entries(mood.probabilities ?? {})
      .filter(([k]) => k !== mood.choice && (PET_MOODS as readonly string[]).includes(k))
      .sort((a, b) => b[1] - a[1])[0];
    const top = mood.probabilities?.[mood.choice];
    const close = next && typeof top === 'number' && top - next[1] <= 0.2;
    return { mood: mood.choice as PetMood, act: act.choice, place: place.choice as PetPlace, confidence: mood.confidence, ...(close ? { runnerUp: next[0] as PetMood } : {}) };
  };
  const cost = body.usage?.cost;
  return { dog: pet('dog'), cat: pet('cat'), ...(typeof cost === 'number' ? { cost } : {}) };
}

export interface JevOptions {
  url?: string;
  model?: string;
  /** The API key: from the environment, or what a shell command prints (a keychain lookup, say). */
  key?: () => Promise<string | undefined>;
  timeoutMs?: number;
  fetch?: typeof fetch;
}

/** The key from `OPENROUTER_API_KEY`, or else the output of the shell command `AGENT_OFFICE_PET_JEV_KEY_COMMAND` (run once). */
export function keyFromEnv(env: NodeJS.ProcessEnv = process.env): () => Promise<string | undefined> {
  let cached: string | undefined;
  return async () => {
    if (env.OPENROUTER_API_KEY) return env.OPENROUTER_API_KEY;
    if (cached) return cached;
    const cmd = env.AGENT_OFFICE_PET_JEV_KEY_COMMAND;
    if (!cmd) return undefined;
    cached = await new Promise<string | undefined>((resolve) => {
      execFile('/bin/sh', ['-c', cmd], { timeout: 3000 }, (err, out) => resolve(err ? undefined : out.trim() || undefined));
    });
    return cached;
  };
}

/** The real thing: one HTTPS request per ask. */
export function httpJev(options: JevOptions = {}): AskJev {
  const url = options.url ?? JEV_URL;
  const model = options.model ?? JEV_MODEL;
  const key = options.key ?? keyFromEnv();
  const timeoutMs = options.timeoutMs ?? 5000;
  const doFetch = options.fetch ?? fetch;
  return async (facts) => {
    const token = await key();
    if (!token) throw new Error('no API key');
    const res = await doFetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, state: briefOf(facts), questions: questionsFor(facts.places) }),
      signal: AbortSignal.timeout(timeoutMs),
      redirect: 'error',
    });
    if (!res.ok) throw new Error(`JEV answered ${res.status}`);
    return parseVerdict(await res.json(), facts.places);
  };
}
